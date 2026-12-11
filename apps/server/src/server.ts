import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import { parseClientMsg, type ServerMsg } from '@duztech/protocol'
import { type Conn, Room, makeCode, type ReplayEvidenceRecorder } from '@duztech/room'
import { type LagOpts, makeLag } from './lag'

const MAX_ROOMS = Number(process.env.MAX_ROOMS ?? 3)
const here = fileURLToPath(new URL('.', import.meta.url))
const DIST = process.env.CLIENT_DIST ?? join(here, '../../client/dist')
const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}

export function startServer(
  port: number,
  opts: LagOpts & {
    collectTickTimes?: boolean
    /**
     * Test-only lockstep pacing (sims-eval). The caller advances the sim with `step(n)` instead of the wall-clock
     * loop. It changes pacing ONLY: every step is the same 100 Hz Room.tick(), with the same per-tick rules. Two
     * consequences of having no wall clock: the room clock is virtual (10 ms per tick, so RTT-based rewind sees a
     * zero-latency network), and the per-socket flood guard is off (it counts wall-clock messages per second).
     * Refused unless DUZ_TEST_LOCKSTEP=1, so a production process cannot enable it by option alone.
     */
    lockstep?: boolean
  } = {},
) {
  if (opts.lockstep && process.env.DUZ_TEST_LOCKSTEP !== '1')
    throw new Error('lockstep mode is test-only: set DUZ_TEST_LOCKSTEP=1')
  const lockstep = opts.lockstep === true
  let virtualMs = 0
  const rooms = new Map<string, Room>()
  let seed = 1
  // E26-E28 transport injectors (tooling; coverage rows E26-E28): deterministic added delay
  // (E26), loss (E27) and jitter (E28) on the real transport, applied to BOTH streams - inbound
  // client messages dispatch late or drop, outbound server messages (snaps included) send late
  // or drop. Fixed delay alone keeps each stream FIFO; jitter can reorder, like a real network.
  // Env fallbacks let a deployed test build run impaired for human multiplayer sessions.
  const lagOpts = {
    latencyMs: opts.latencyMs ?? Number(process.env.DUZ_LATENCY_MS ?? 0),
    lossRate: opts.lossRate ?? Number(process.env.DUZ_LOSS_RATE ?? 0),
    jitterMs: opts.jitterMs ?? Number(process.env.DUZ_JITTER_MS ?? 0),
    seed: opts.seed ?? Number(process.env.DUZ_LAG_SEED ?? 1),
  }
  let connSeq = 0
  // E29 soak tooling: per-tick wall times, collected only when a test asks for them.
  const tickTimes: number[] = []

  const http = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          humans: [...rooms.values()].reduce((a, r) => a + r.humans, 0),
        }),
      )
      return
    }
    let rel = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '')
    if (rel === '/' || rel === '') rel = '/index.html'
    let file = join(DIST, rel)
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory())
      file = join(DIST, 'index.html')
    if (!existsSync(file)) {
      res.writeHead(404)
      res.end('client not built')
      return
    }
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
    })
    res.end(readFileSync(file))
  })

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024 })

  interface Session {
    room?: Room
    id?: number
    msgs: number
    windowStart: number
  }
  const sessions = new WeakMap<WebSocket, Session>()

  wss.on('connection', (ws) => {
    const s: Session = { msgs: 0, windowStart: Date.now() }
    sessions.set(ws, s)
    // One injector per connection so each connection's loss/jitter streams are deterministic.
    const lag = makeLag({ ...lagOpts, seed: lagOpts.seed + connSeq++ })
    const conn: Conn = {
      send: (m: ServerMsg) =>
        lag.outbound(() => {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m))
        }),
    }
    ws.on('message', (data) => {
      const now = Date.now()
      if (now - s.windowStart > 1000) {
        s.windowStart = now
        s.msgs = 0
      }
      if (!lockstep && ++s.msgs > 60) return // flood guard (off in lockstep: no wall clock)
      const msg = parseClientMsg(data.toString())
      if (!msg) return conn.send({ t: 'error', message: 'bad message' })
      lag.inbound(() => dispatch(msg))
    })
    // Inbound dispatch, delayed or dropped by the injector the way a network would deliver it.
    const dispatch = (msg: ReturnType<typeof parseClientMsg>) => {
      if (!msg) return
      // #283 review: a create/join dispatched after the socket closed must not seat a dead conn.
      if (ws.readyState !== ws.OPEN) return
      switch (msg.t) {
        case 'spong':
          return s.room && s.id !== undefined ? s.room.pong(s.id, msg.n) : undefined
        case 'ping':
          return conn.send({ t: 'pong', c: msg.c })
        case 'create': {
          if (s.room) return
          if (rooms.size >= MAX_ROOMS)
            return conn.send({
              t: 'error',
              message: 'Server is full (room cap). Try a code instead.',
            })
          let code = makeCode(Math.random)
          while (rooms.has(code)) code = makeCode(Math.random)
          const room = lockstep ? new Room(code, seed++, () => virtualMs) : new Room(code, seed++)
          rooms.set(code, room)
          const id = room.join(msg.name, conn)
          if (id === null) return conn.send({ t: 'error', message: 'room full' })
          s.room = room
          s.id = id
          return conn.send({ t: 'welcome', id, code, host: true, tickRate: 100 })
        }
        case 'join': {
          if (s.room) return
          const room = rooms.get(msg.code)
          if (!room) return conn.send({ t: 'error', message: `No room ${msg.code}` })
          const id = room.join(msg.name, conn)
          if (id === null) return conn.send({ t: 'error', message: 'Room is full (6v6)' })
          s.room = room
          s.id = id
          return conn.send({
            t: 'welcome',
            id,
            code: room.code,
            host: room.hostId === id,
            tickRate: 100,
          })
        }
        case 'input':
          return s.room && s.id !== undefined ? s.room.pushInput(s.id, msg.cmds) : undefined
        case 'bots':
          if (!s.room || s.id !== s.room.hostId) return undefined
          s.room.setTeamMax(msg.max)
          s.room.setFillBots(msg.fill)
          if (msg.difficulty !== undefined) s.room.setBotDifficulty(msg.difficulty)
          if (msg.autobalance !== undefined) s.room.setAutoBalance(msg.autobalance)
          return undefined
        case 'team': {
          if (!s.room || s.id === undefined) return undefined
          const message = s.room.teamRefusalMessage(s.id, msg.team)
          const ok = s.room.setTeam(s.id, msg.team)
          if (!ok) conn.send({ t: 'error', message: message ?? 'That team is full (6 players)' })
          return undefined
        }
      }
    }
    ws.on('close', () => {
      if (s.room && s.id !== undefined) s.room.leave(s.id)
    })
  })

  // Fixed-step loop with catch-up (bounded) so a slow tick does not spiral.
  const STEP = 1000 / 100
  let last = Date.now()
  let acc = 0
  const loop = lockstep
    ? undefined
    : setInterval(() => {
        const now = Date.now()
        acc = Math.min(acc + (now - last), STEP * 6)
        last = now
        while (acc >= STEP) {
          acc -= STEP
          for (const r of rooms.values()) {
            if (opts.collectTickTimes) {
              const t0 = performance.now()
              r.tick()
              tickTimes.push(performance.now() - t0)
            } else r.tick()
          }
        }
        for (const [code, r] of rooms)
          if (r.humans === 0 && r.idleSince && now - r.idleSince > 30_000) rooms.delete(code)
      }, 8)

  http.listen(port, () => console.log(`duztech server on :${port}, dist=${DIST}`))
  /** Lockstep only: run n ticks of every room. Idle-room cleanup is skipped (test rooms are short-lived). */
  const step = (n: number): void => {
    if (!lockstep) throw new Error('step() needs lockstep mode')
    for (let i = 0; i < n; i++) {
      virtualMs += 1000 / 100
      for (const r of rooms.values()) r.tick()
    }
  }

  return {
    http,
    wss,
    rooms,
    step,
    attachReplayEvidence: (
      code: string,
      ids: readonly number[],
      recorder: ReplayEvidenceRecorder,
    ) => {
      if (!lockstep) throw Error('replay evidence needs an explicitly enabled lockstep server')
      const room = rooms.get(code)
      if (!room) throw Error('unknown replay room')
      room.attachReplayEvidence(ids, (row) => {
        recorder.record(row)
        if (row.kind === 'baseline' && !recorder.started)
          throw Error('invalid replay baseline; observer not attached')
      })
    },
    tickTimes,
    stop: () => {
      if (loop) clearInterval(loop)
      wss.close()
      http.close()
    },
  }
}
