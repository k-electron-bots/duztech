import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, type WebSocket } from 'ws'
import { parseClientMsg, type ServerMsg } from '@duztech/protocol'
import { type Conn, Room, makeCode } from '@duztech/room'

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

export function startServer(port: number, opts: { latencyMs?: number } = {}) {
  const rooms = new Map<string, Room>()
  let seed = 1
  // E26 latency injector (tooling; coverage row E26): deterministic ADDED one-way delay on the
  // real transport, applied symmetrically - inbound client messages dispatch LATENCY_MS after
  // arrival, outbound server messages send LATENCY_MS late. Equal delays keep each stream FIFO.
  // Env fallback lets a deployed test build run delayed for human multiplayer sessions.
  const LATENCY_MS = opts.latencyMs ?? Number(process.env.DUZ_LATENCY_MS ?? 0)
  const delay = (run: () => void) => (LATENCY_MS > 0 ? setTimeout(run, LATENCY_MS) : run())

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
    const conn: Conn = {
      send: (m: ServerMsg) =>
        delay(() => {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m))
        }),
    }
    ws.on('message', (data) => {
      const now = Date.now()
      if (now - s.windowStart > 1000) {
        s.windowStart = now
        s.msgs = 0
      }
      if (++s.msgs > 60) return // flood guard
      const msg = parseClientMsg(data.toString())
      if (!msg) return conn.send({ t: 'error', message: 'bad message' })
      delay(() => dispatch(msg))
    })
    // Inbound dispatch, delayed by the injector (E26) the way a network would deliver it.
    const dispatch = (msg: ReturnType<typeof parseClientMsg>) => {
      if (!msg) return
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
          const room = new Room(code, seed++)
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
          s.room.setBots({ T: msg.T, CT: msg.CT })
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
  const loop = setInterval(() => {
    const now = Date.now()
    acc = Math.min(acc + (now - last), STEP * 6)
    last = now
    while (acc >= STEP) {
      acc -= STEP
      for (const r of rooms.values()) r.tick()
    }
    for (const [code, r] of rooms)
      if (r.humans === 0 && r.idleSince && now - r.idleSince > 30_000) rooms.delete(code)
  }, 8)

  http.listen(port, () => console.log(`duztech server on :${port}, dist=${DIST}`))
  return {
    http,
    wss,
    rooms,
    stop: () => {
      clearInterval(loop)
      wss.close()
      http.close()
    },
  }
}
