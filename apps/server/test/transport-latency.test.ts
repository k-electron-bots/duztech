import { afterAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Ledger row E26: deterministic added delay on the REAL transport for test runs (0/50/100 ms
// one-way labels, symmetric on both streams; tooling, no reference). Prerequisite for E21/E22
// (test-side) and E24. The injector wraps the server's real ws surface: inbound client messages
// are dispatched LATENCY_MS after arrival, outbound server messages send LATENCY_MS late, so an
// unmodified client (human tester sessions included) experiences the full round trip.

const LAG_PORT = 18131
const BASE_PORT = 18132

function rtt(port: number, c: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`)
    const t0 = performance.now()
    ws.on('open', () => ws.send(JSON.stringify({ t: 'ping', c })))
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg
      if (m.t === 'pong' && m.c === c) {
        resolve(performance.now() - t0)
        ws.close()
      }
    })
    ws.on('error', reject)
    setTimeout(() => reject(new Error('pong timeout')), 5000)
  })
}

describe('E26 transport latency injector (real ws transport)', () => {
  const lag = startServer(LAG_PORT, { latencyMs: 50 })
  const base = startServer(BASE_PORT)
  afterAll(() => {
    lag.stop()
    base.stop()
  })

  it('adds the configured one-way delay to both streams (ping RTT >= 2x latency)', async () => {
    const t = await rtt(LAG_PORT, 1)
    // 50 ms out + 50 ms back = 100 ms floor; generous ceiling for CI scheduling jitter.
    expect(t).toBeGreaterThanOrEqual(95)
    expect(t).toBeLessThan(1000)
  })

  it('is off by default (baseline RTT stays fast)', async () => {
    const t = await rtt(BASE_PORT, 1)
    expect(t).toBeLessThan(50)
  })

  it('preserves per-stream message order (FIFO through the delay)', async () => {
    const ws = new WebSocket(`ws://localhost:${LAG_PORT}/ws`)
    const pongs: number[] = []
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => {
        // Three pings back-to-back: equal added delay must deliver the pongs in send order.
        for (let c = 1; c <= 3; c++) ws.send(JSON.stringify({ t: 'ping', c }))
      })
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg
        if (m.t === 'pong') {
          pongs.push(m.c)
          if (pongs.length === 3) resolve()
        }
      })
      ws.on('error', reject)
      setTimeout(() => reject(new Error('pong timeout')), 5000)
    })
    ws.close()
    expect(pongs).toEqual([1, 2, 3])
  })

  it('delays room traffic too (welcome arrives after the added latency)', async () => {
    const ws = new WebSocket(`ws://localhost:${LAG_PORT}/ws`)
    const t0 = performance.now()
    const elapsed = await new Promise<number>((resolve, reject) => {
      ws.on('open', () => ws.send(JSON.stringify({ t: 'create', name: 'lagprobe' })))
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg
        if (m.t === 'welcome') resolve(performance.now() - t0)
      })
      ws.on('error', reject)
      setTimeout(() => reject(new Error('welcome timeout')), 5000)
    })
    ws.close()
    expect(elapsed).toBeGreaterThanOrEqual(95)
  })
})
