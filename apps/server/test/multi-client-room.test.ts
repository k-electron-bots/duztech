import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Ledger row E32 (owner ruling 2026-12-04): several REAL WebSocket clients join one
// room; join / team-pick / play / round-restart flow; each client sees the others'
// movement and shots; round state consistent across clients; all clients functional
// through a full round. Pass bar: no divergence in shared round state.
// Transport here is the real ws server (startServer, real sockets); the round-end
// trigger uses the in-process room handle (srv.rooms), like a server admin action.

let srv: ReturnType<typeof startServer>
const PORT = 18124
beforeAll(() => {
  srv = startServer(PORT)
})
afterAll(() => srv.stop())

type Snap = Extract<ServerMsg, { t: 'snap' }>

function client(): Promise<{
  ws: WebSocket
  msgs: ServerMsg[]
  send: (o: unknown) => void
  next: (pred: (m: ServerMsg) => boolean, ms?: number) => Promise<ServerMsg>
}> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`)
    const msgs: ServerMsg[] = []
    const waiters: { pred: (m: ServerMsg) => boolean; res: (m: ServerMsg) => void }[] = []
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg
      msgs.push(m)
      for (const w of [...waiters])
        if (w.pred(m)) {
          waiters.splice(waiters.indexOf(w), 1)
          w.res(m)
        }
    })
    const next = (pred: (m: ServerMsg) => boolean, ms = 3000) =>
      new Promise<ServerMsg>((res, rej) => {
        const hit = msgs.find(pred)
        if (hit) return res(hit)
        waiters.push({ pred, res })
        setTimeout(() => rej(new Error('timeout')), ms)
      })
    ws.on('open', () => resolve({ ws, msgs, send: (o) => ws.send(JSON.stringify(o)), next }))
  })
}

const cmd = (seq: number, o: object = {}) => ({
  seq,
  forward: 0,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 0,
  viewTick: 0,
  ...o,
})

const liveSnap = (pred: (s: Snap) => boolean) => (m: ServerMsg) =>
  m.t === 'snap' && !m.waiting && m.tick >= m.freezeUntil && pred(m)

describe('E32: multi-client room flow (real websockets)', () => {
  it('three clients join, pick teams, see each other move and shoot, stay consistent, and play through a round restart', async () => {
    // --- join + team-pick flow: host creates, friend joins by code, sides chosen.
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const wa = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', T: 0, CT: 0 })
    const b = await client()
    b.send({ t: 'join', code: wa.code, name: 'Friend' })
    const wb = (await b.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    expect(wb.code).toBe(wa.code)
    a.send({ t: 'team', team: 'T' })
    a.send({ t: 'appearance', slot: 0 })
    b.send({ t: 'team', team: 'CT' })
    b.send({ t: 'appearance', slot: 0 })
    const started = (await b.next(
      (m) => m.t === 'snap' && !m.waiting && m.players.length === 2,
    )) as Snap
    expect(started.players.map((p) => p.team).sort()).toEqual(['CT', 'T'])

    // --- late join: the third client arrives after the match has started.
    const c = await client()
    c.send({ t: 'join', code: wa.code, name: 'Late' })
    const wc = (await c.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    c.send({ t: 'team', team: 'CT' })
    c.send({ t: 'appearance', slot: 0 })
    const withLate = (await a.next(
      (m) => m.t === 'snap' && m.players.some((p) => p.id === wc.id && p.team === 'CT'),
    )) as Snap
    expect(withLate.players.length).toBe(3)

    // --- wait out the freeze so everyone is live.
    await a.next(
      liveSnap((s) => s.players.filter((p) => p.alive).length === 3),
      20000,
    )

    // --- movement visibility: b holds forward; BOTH other clients see b move.
    const bSnap0 = (await a.next(
      liveSnap((s) => s.players.some((p) => p.id === wb.id && p.alive)),
      20000,
    )) as Snap
    const bYaw = bSnap0.players.find((p) => p.id === wb.id)?.yaw ?? 0
    const bPos0 = bSnap0.players.find((p) => p.id === wb.id)?.pos
    if (!bPos0) throw new Error('b missing on host snap')
    let seq = 1
    const iv = setInterval(
      () => b.send({ t: 'input', cmds: [cmd(seq++, { forward: 1, yaw: bYaw })] }),
      50,
    )
    const dist = (p: [number, number, number], q: [number, number, number]) =>
      Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
    const bMovedOnA = (await a.next(
      liveSnap((s) => {
        const p = s.players.find((x) => x.id === wb.id)?.pos
        return p !== undefined && dist(p, bPos0) > 20
      }),
      20000,
    )) as Snap
    const bMovedOnC = (await c.next(
      liveSnap((s) => {
        const p = s.players.find((x) => x.id === wb.id)?.pos
        return p !== undefined && dist(p, bPos0) > 20
      }),
      20000,
    )) as Snap
    expect(bMovedOnA.players.find((p) => p.id === wb.id)).toBeDefined()
    expect(bMovedOnC.players.find((p) => p.id === wb.id)).toBeDefined()

    // --- shot visibility: b fires; BOTH other clients receive b's shot event and
    // --- the host sees b's ammo drop.
    const bAmmo0 = bMovedOnA.players.find((p) => p.id === wb.id)?.ammo ?? 0
    b.send({ t: 'input', cmds: [cmd(seq++, { fire: true, yaw: bYaw })] })
    for (const watcher of [a, c]) {
      const shotSnap = (await watcher.next(
        (m) => m.t === 'snap' && m.events.some((e) => e.t === 'shot' && e.id === wb.id),
        5000,
      )) as Snap
      expect(shotSnap.events.find((e) => e.t === 'shot' && e.id === wb.id)).toBeDefined()
    }
    clearInterval(iv)
    const afterShot = (await a.next(
      liveSnap((s) => (s.players.find((p) => p.id === wb.id)?.ammo ?? bAmmo0) < bAmmo0),
      5000,
    )) as Snap
    expect(afterShot.players.find((p) => p.id === wb.id)?.ammo).toBeLessThan(bAmmo0)

    // --- round-state consistency: the same tick's snap is identical on two clients
    // --- (players, score, round phase). Events are per-seat, so they are excluded.
    const room = [...srv.rooms.values()].find((r) => r.code === wa.code)
    if (!room) throw new Error('room missing')
    const tickA = afterShot.tick
    const sameOnC = (await c.next((m) => m.t === 'snap' && m.tick === tickA, 5000)) as Snap
    // snap.tick must be a real game tick: at or below the in-process game tick, on the
    // broadcast cadence boundary, and within cadence + event-loop lag of it (kills a
    // broadcast tick+1 mutation).
    const gTick = room.game.tick
    expect(sameOnC.tick).toBeLessThanOrEqual(gTick)
    expect(gTick - sameOnC.tick).toBeLessThanOrEqual(7)
    expect(sameOnC.tick % 5).toBe(0) // SNAP_EVERY cadence boundary
    const strip = (s: Snap) => ({
      players: s.players.map((p) => ({ ...p })),
      score: s.score,
      roundWinner: s.roundWinner,
      freezeUntil: s.freezeUntil,
      waiting: s.waiting,
    })
    expect(strip(sameOnC)).toEqual(strip(afterShot))

    // --- round restart flow: the only T goes down (in-process handle, like an
    // --- admin action); every client sees the decision, the dwell, and the new round.
    const hostPlayer = room.game.players.get(wa.id)
    if (!hostPlayer) throw new Error('host player missing')
    hostPlayer.alive = false
    // New-round snaps must come AFTER the decision: round-1 freeze snaps in the
    // backlog also satisfy roundWinner null + freezeUntil > tick, so gate on tick.
    const dwellTicks: number[] = []
    for (const watcher of [a, b, c]) {
      const dwell = (await watcher.next(
        (m) => m.t === 'snap' && m.roundWinner === 'CT',
        5000,
      )) as Snap
      expect(dwell.roundWinner).toBe('CT')
      dwellTicks.push(dwell.tick)
    }
    for (const [i, watcher] of [a, b, c].entries()) {
      const dwellTick = dwellTicks[i]
      const newRound = (await watcher.next(
        (m) =>
          m.t === 'snap' &&
          m.tick > (dwellTick ?? 0) &&
          m.roundWinner === null &&
          m.freezeUntil > m.tick &&
          m.players.filter((p) => p.alive).length === 3,
        15000,
      )) as Snap
      expect(newRound.score.CT).toBe(1)
    }

    // --- functional through the full round: after the restart + freeze, the host
    // --- moves and the late joiner sees it.
    const aSnap0 = (await c.next(
      liveSnap((s) => s.players.some((p) => p.id === wa.id && p.alive)),
      20000,
    )) as Snap
    const aYaw = aSnap0.players.find((p) => p.id === wa.id)?.yaw ?? 0
    const aPos0 = aSnap0.players.find((p) => p.id === wa.id)?.pos
    if (!aPos0) throw new Error('a missing on c snap')
    let seqA = 1
    const ivA = setInterval(
      () => a.send({ t: 'input', cmds: [cmd(seqA++, { forward: 1, yaw: aYaw })] }),
      50,
    )
    for (const watcher of [b, c]) {
      await watcher.next(
        liveSnap((s) => {
          const p = s.players.find((x) => x.id === wa.id)?.pos
          return p !== undefined && dist(p, aPos0) > 20
        }),
        20000,
      )
    }
    clearInterval(ivA)

    a.ws.close()
    b.ws.close()
    c.ws.close()
  }, 90000)
})
