import { afterAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Row E29: 12-client soak (6v6 full room). No reference equivalent (the reference caps at its
// own maxplayers); pass bar = the E-row tolerances still hold. Replica-side only: there is no
// renderer in node, so CLIENT fps under a full room is NOT covered here (browser-side, human
// session). Bars: initial a priori set measured first, then RE-BASED by the judge 2026-12-05
// (ADR 0004) after the first measurements:
// - Server tick budget at 100 Hz, judged on the distribution, not the max: mean <= 1 ms,
//   p99 <= 5 ms, absolute ceiling 50 ms (single sub-11 ms process-noise ticks are imperceptible
//   and do not fail the soak); the soak window must also collect ~500 ticks (real time kept).
// - Snapshot size: link-budget ceiling - every snap <= 10 KB at 20 Hz/12 clients (200 KB/s per
//   client, ~1.6 Mbps, broadband-safe, ~2.5x the measured 7.47 KB max; replaces the invented
//   4096 B bar; no optimization work until client count or rate changes).
// - Delivery: snaps broadcast at 20 Hz (SNAP_EVERY=5, room.ts:47 - the bar premise, corrected
//   from an initial 100 Hz misread): every client receives >= 95% as many snaps as the
//   best-served client, and that maximum is >= 90 over the 5 s window. (The exact 100/100
//   per-client delivery seen in every run so far is the measurement, not the gate.)
// Reviewer notes (#291): the max-tick figure is host-dependent (a slower box measured
// 12.6-13.6 ms, still far under the 50 ms ceiling; the distribution bars are the gate). The
// shared-state check is 2-way (clients 1-2, up to 50 same-tick pairs), not 12-way; tick-count
// gate is 490-510.
// - Shared state: same-tick snaps deep-equal across clients (players/score/round/boxes/pickups;
//   ack and events excluded as per-seat), plus all 12 sockets still open at the end.

const PORT = 18151
const SOAK_MS = 5000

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

describe('E29: 12-client soak (6v6 full room)', () => {
  const srv = startServer(PORT, { collectTickTimes: true })
  afterAll(() => srv.stop())

  it('full room: tick budget, snap size, delivery, shared state', async () => {
    // --- 12 real ws clients join one room and split 6v6.
    const clients: {
      ws: WebSocket
      id: number
      snaps: Snap[]
      snapBytes: number[]
    }[] = []
    let code = ''
    const connect = (i: number) =>
      new Promise<{ ws: WebSocket; id: number; snaps: Snap[]; snapBytes: number[] }>(
        (resolve, reject) => {
          const ws = new WebSocket(`ws://localhost:${PORT}/ws`)
          const rec = { ws, id: -1, snaps: [] as Snap[], snapBytes: [] as number[] }
          ws.on('message', (d) => {
            const raw = d.toString()
            const m = JSON.parse(raw) as ServerMsg
            if (m.t === 'welcome') {
              rec.id = m.id
              if (i === 0) code = m.code
              resolve(rec)
            } else if (m.t === 'snap') {
              rec.snaps.push(m)
              rec.snapBytes.push(raw.length)
            }
          })
          ws.on('error', reject)
          ws.on('open', () =>
            ws.send(
              JSON.stringify(
                i === 0 ? { t: 'create', name: 'P1' } : { t: 'join', code, name: `P${i + 1}` },
              ),
            ),
          )
          setTimeout(() => reject(new Error('welcome timeout')), 10000)
        },
      )
    for (let i = 0; i < 12; i++) {
      const c = await connect(i)
      clients.push(c)
      c.ws.send(JSON.stringify({ t: 'team', team: i % 2 === 0 ? 'T' : 'CT' }))
      c.ws.send(JSON.stringify({ t: 'appearance', slot: 0 })) // joinclass: auto-select
    }
    expect(code).not.toBe('')

    // --- wait for the round to be live for everyone (freeze over, 12 alive).
    const live = (s: Snap) =>
      !s.waiting && s.tick >= s.freezeUntil && s.players.filter((p) => p.alive).length === 12
    await new Promise<void>((resolve, reject) => {
      const t = setInterval(() => {
        if (clients[0]?.snaps.some(live)) {
          clearInterval(t)
          resolve()
        }
      }, 50)
      setTimeout(() => reject(new Error('never went live')), 30000)
    })

    // --- soak: every client sends movement + periodic fire at a production cadence (3 cmds per
    // 30 ms), for SOAK_MS. Tick-time collection starts now (the loaded window).
    srv.tickTimes.length = 0
    for (const c of clients) {
      c.snaps.length = 0
      c.snapBytes.length = 0
    }
    const timers = clients.map((c, i) => {
      let seq = 1
      return setInterval(() => {
        const yaw = (i * 30 + seq) % 360
        const fire = seq % 33 === 0 // a shot about once a second per player
        c.ws.send(
          JSON.stringify({
            t: 'input',
            cmds: [0, 1, 2].map(() => cmd(seq++, { forward: 1, yaw, fire })),
          }),
        )
      }, 30)
    })
    await new Promise((r) => setTimeout(r, SOAK_MS))
    for (const t of timers) clearInterval(t)

    // --- bar 1: server tick budget.
    const tt = srv.tickTimes
    expect(tt.length).toBeGreaterThanOrEqual(490) // ~500 at 100 Hz: the server keeps up
    expect(tt.length).toBeLessThanOrEqual(510)
    const mean = tt.reduce((a, b) => a + b, 0) / tt.length
    const maxTick = Math.max(...tt)
    const sortedTt = [...tt].sort((a, b) => b - a)
    console.log(
      `E29 soak: ticks=${tt.length} mean=${mean.toFixed(3)} ms max=${maxTick.toFixed(2)} ms ` +
        `over5=${tt.filter((t) => t > 5).length} over8=${tt.filter((t) => t > 8).length} ` +
        `top5=${sortedTt
          .slice(0, 5)
          .map((t) => t.toFixed(2))
          .join(',')} ` +
        `p99=${(sortedTt[Math.floor(sortedTt.length * 0.01)] ?? 0).toFixed(2)}`,
    )
    const p99Tick = sortedTt[Math.floor(sortedTt.length * 0.01)] ?? 0
    expect(mean, 'mean tick <= 1 ms (judge 2026-12-05)').toBeLessThanOrEqual(1)
    expect(p99Tick, 'p99 tick <= 5 ms (judge 2026-12-05)').toBeLessThanOrEqual(5)
    expect(maxTick, 'absolute ceiling 50 ms (judge 2026-12-05)').toBeLessThanOrEqual(50)

    // --- bar 2: snapshot size.
    const allBytes = clients.flatMap((c) => c.snapBytes)
    const maxBytes = Math.max(...allBytes)
    const sorted = [...allBytes].sort((a, b) => a - b)
    const p50Bytes = sorted[Math.floor(sorted.length / 2)] ?? 0
    console.log(`E29 soak: snap bytes p50=${p50Bytes} max=${maxBytes} n=${allBytes.length}`)

    // --- bar 3: delivery (20 Hz broadcast: every client within 95% of the best-served).
    const counts = clients.map((c) => c.snaps.length)
    const maxN = Math.max(...counts)
    console.log(`E29 soak: snaps per client: ${counts.join(',')}`)
    expect(maxN, 'best-served client >= 90 snaps (20 Hz x 5 s)').toBeGreaterThanOrEqual(90)
    for (const [i, n] of counts.entries())
      expect(n, `client ${i + 1} within 95% of best-served`).toBeGreaterThanOrEqual(
        Math.floor(0.95 * maxN),
      )

    // --- bar 4: shared state - same-tick snaps deep-equal across clients 1 and 2.
    const byTick = new Map(clients[1]?.snaps.map((s) => [s.tick, s]))
    const strip = (s: Snap) => {
      const { ack, events, ...shared } = s
      return shared
    }
    let compared = 0
    for (const s of clients[0]?.snaps ?? []) {
      const other = byTick.get(s.tick)
      if (!other) continue
      expect(strip(other)).toEqual(strip(s))
      compared++
      if (compared >= 50) break
    }
    expect(compared).toBeGreaterThan(0)

    // --- all 12 still functional.
    for (const c of clients) {
      expect(c.ws.readyState).toBe(WebSocket.OPEN)
      c.ws.close()
    }

    // --- bar 2 asserted last so a size verdict never hides the other bars' results. Judge's
    // link-budget ceiling (2026-12-05): 10 KB/snap at 20 Hz/12 clients.
    expect(maxBytes, 'every snap <= 10 KB (judge link-budget ceiling)').toBeLessThanOrEqual(10240)
  }, 60000)
})
