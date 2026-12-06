import { afterAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Row E34 (client-timeout parity, judge ruling 2026-12-05), real-transport side: the
// hidden-tab client keeps its socket open but goes silent (rAF stopped => no new cmds).
// Measured on the real transport:
// - The player STOPS once its queue drains: stand-still starvation, no stale-input ghost
//   movement (the ruled defect). The sim runs no movement step on a hold tick (game.ts:697).
// - The seat persists below the timeout (3 s << 30 s), still in the player list, still alive.
// - Snaps keep flowing to the silent client.
// - On resume, fresh cmds are consumed (ack advances).
// The 30 s drop itself is unit-pinned with a fake clock (packages/room/test/silence-timeout.test.ts:
// 29.999 s persists, 30.001 s drops, clock resets per cmd, lobby seats included) - no 30 s
// real-time test here.
// Supersedes the E31-era pins in this file (seat persisted forever, last cmd repeated), which
// the ruling replaced.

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

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('E34 server interplay: silent-but-connected client (hidden tab)', () => {
  const srv = startServer(PORT)
  afterAll(() => srv.stop())

  it('player stops after queue drain, seat persists below the timeout, snaps continue, resume works', async () => {
    const a = await client(PORT)
    const welcomeP = new Promise<number>((resolve, reject) => {
      a.ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg
        if (m.t === 'welcome') resolve(m.id)
      })
      setTimeout(() => reject(new Error('welcome timeout')), 5000)
    })
    a.send({ t: 'create', name: 'Hider' })
    a.send({ t: 'bots', max: 6, fill: false }) // a humans-only room: no bot wanders into the measurement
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

    const posOf = (s: Snap | undefined, id: number) => s?.players.find((p) => p.id === id)?.pos
    const beforePump = posOf(b.snaps[b.snaps.length - 1] as Snap, welcomeA)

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

    const snapsBefore = a.snaps.length

    // 1.5 s of silence: any queued cmds drain (60-cap queue = 0.6 s at most), then the
    // stand-still rule holds the player frozen.
    await new Promise((r) => setTimeout(r, 1500))
    const settled = posOf(b.snaps[b.snaps.length - 1] as Snap, welcomeA)
    // 1.5 s more of silence.
    await new Promise((r) => setTimeout(r, 1500))
    const during = b.snaps[b.snaps.length - 1] as Snap
    const p1 = posOf(during, welcomeA)

    // (a) The run really moved the player (precondition) ...
    expect(beforePump).toBeDefined()
    expect(settled).toBeDefined()
    expect(dist(settled as number[], beforePump as number[])).toBeGreaterThan(1)
    // ... and once the queue was drained the player STOPPED: no ghost movement (defect fix).
    expect(p1).toBeDefined()
    expect(dist(p1 as number[], settled as number[]), 'silent client stands still').toBeLessThan(1)

    // (b) The seat persisted below the timeout: still in the player list, still alive.
    expect(during.players.some((p) => p.id === welcomeA && p.alive)).toBe(true)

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
