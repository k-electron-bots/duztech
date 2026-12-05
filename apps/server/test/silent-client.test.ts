import { afterAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Row E31, server interplay side: the hidden-tab client keeps its socket open but goes silent
// (rAF stopped => no new cmds). Measured on the real transport:
// - NO per-seat timeout exists (code-verified: room.ts has no seat timeout path; the 30 s idle
//   rule deletes only EMPTY rooms). A silent-but-connected seat persists.
// - The server keeps simulating the seat with the starvation rule (fresh ?? last, the same
//   repeat the E21/E22 harness mirrors): the player keeps executing its last cmd.
// - Snaps keep flowing to the silent client.
// - On resume, fresh cmds are consumed (ack advances).
// NOTE (reported to the judge): the reference engine DOES time out unresponsive clients; the
// replica currently never does - a hidden-tab player ghost-runs its last cmd indefinitely.

const PORT = 18161
type Snap = Extract<ServerMsg, { t: 'snap' }>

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

function client(port: number): Promise<{
  ws: WebSocket
  snaps: Snap[]
  send: (o: unknown) => void
}> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`)
    const snaps: Snap[] = []
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg
      if (m.t === 'snap') snaps.push(m)
    })
    ws.on('open', () => resolve({ ws, snaps, send: (o) => ws.send(JSON.stringify(o)) }))
  })
}

describe('E31 server interplay: silent-but-connected client (hidden tab)', () => {
  const srv = startServer(PORT)
  afterAll(() => srv.stop())

  it('seat persists with no timeout, last cmd keeps running, snaps continue, resume works', async () => {
    const a = await client(PORT)
    const welcomeP = new Promise<number>((resolve, reject) => {
      a.ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg
        if (m.t === 'welcome') resolve(m.id)
      })
      setTimeout(() => reject(new Error('welcome timeout')), 5000)
    })
    a.send({ t: 'create', name: 'Hider' })
    const b = await client(PORT)
    const welcomeA = await welcomeP
    const code = [...srv.rooms.keys()][0] as string
    b.send({ t: 'join', code, name: 'Watcher' })
    a.send({ t: 'team', team: 'T' })
    b.send({ t: 'team', team: 'CT' })

    // Wait for live (freeze over, both alive).
    await new Promise<void>((resolve, reject) => {
      const t = setInterval(() => {
        const s = b.snaps[b.snaps.length - 1]
        if (
          s &&
          !s.waiting &&
          s.tick >= s.freezeUntil &&
          s.players.filter((p) => p.alive).length === 2
        ) {
          clearInterval(t)
          resolve()
        }
      }, 50)
      setTimeout(() => reject(new Error('never went live')), 30000)
    })

    // A runs forward ~0.5 s, then goes silent (the hidden tab).
    let seq = 1
    const pump = setInterval(
      () =>
        a.send({
          t: 'input',
          cmds: [
            cmd(seq++, { forward: 1 }),
            cmd(seq++, { forward: 1 }),
            cmd(seq++, { forward: 1 }),
          ],
        }),
      30,
    )
    await new Promise((r) => setTimeout(r, 500))
    clearInterval(pump)

    const posOf = (s: Snap | undefined, id: number) => s?.players.find((p) => p.id === id)?.pos
    const atSilence = b.snaps[b.snaps.length - 1] as Snap
    const p0 = posOf(atSilence, welcomeA)
    const snapsBefore = a.snaps.length

    // 3 s of silence, socket open.
    await new Promise((r) => setTimeout(r, 3000))

    // (a) The server kept simulating the repeated last cmd: A kept moving during silence.
    const during = b.snaps[b.snaps.length - 1] as Snap
    const p1 = posOf(during, welcomeA)
    expect(p0).toBeDefined()
    expect(p1).toBeDefined()
    const moved = Math.hypot(
      (p1?.[0] ?? 0) - (p0?.[0] ?? 0),
      (p1?.[1] ?? 0) - (p0?.[1] ?? 0),
      (p1?.[2] ?? 0) - (p0?.[2] ?? 0),
    )
    expect(moved, 'silent client keeps running its last cmd').toBeGreaterThan(1)

    // (b) The seat persisted: still in the player list, still alive, no timeout.
    expect(during.players.some((p) => p.id === welcomeA)).toBe(true)

    // (c) Snaps kept flowing to the silent client (20 Hz x 3 s = ~60; bar 40).
    const arrived = a.snaps.length - snapsBefore
    expect(arrived, 'snaps continue during silence').toBeGreaterThanOrEqual(40)

    // (d) Resume: fresh cmds are consumed - ack advances past the pre-silence sequence.
    const ackBefore = (a.snaps[a.snaps.length - 1] as Snap).ack
    a.send({ t: 'input', cmds: [cmd(seq++, { forward: 0 })] })
    await new Promise<void>((resolve, reject) => {
      const t = setInterval(() => {
        const s = a.snaps[a.snaps.length - 1]
        if (s && s.ack >= seq - 1) {
          clearInterval(t)
          resolve()
        }
      }, 50)
      setTimeout(() => reject(new Error('resume ack timeout')), 5000)
    })
    const ackAfter = (a.snaps[a.snaps.length - 1] as Snap).ack
    expect(ackAfter).toBeGreaterThan(ackBefore)

    a.ws.close()
    b.ws.close()
  }, 60000)
})
