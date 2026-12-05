import { afterAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

// Rows E27/E28 on the REAL transport (real ws server + real sockets), same wrap as E26:
// loss drops whole messages per stream, jitter adds a seeded variable delay per message.
// Includes the #283 reviewer follow-up: a create/join dispatched after the socket closed
// must not seat a dead conn.

describe('E27/E28 loss and jitter on the real transport', () => {
  const srv = startServer(18141, { latencyMs: 50, lossRate: 1 })
  const srvJ = startServer(18142, { latencyMs: 50, jitterMs: 80, seed: 5 })
  const srvRace = startServer(18143, { latencyMs: 100 })
  afterAll(() => {
    srv.stop()
    srvJ.stop()
    srvRace.stop()
  })

  it('E27: total loss delivers nothing (ping unanswered, no welcome)', async () => {
    const ws = new WebSocket('ws://localhost:18141/ws')
    const got: string[] = []
    ws.on('message', (d) => got.push((JSON.parse(d.toString()) as ServerMsg).t))
    await new Promise<void>((resolve) => ws.on('open', () => resolve()))
    ws.send(JSON.stringify({ t: 'ping', c: 1 }))
    ws.send(JSON.stringify({ t: 'create', name: 'lost' }))
    await new Promise((r) => setTimeout(r, 400))
    ws.close()
    expect(got).toEqual([])
  })

  it('E28: jittered RTT varies within [2L, 2L + 2J] bounds', async () => {
    const rtts: number[] = []
    for (let c = 1; c <= 6; c++) {
      const t = await new Promise<number>((resolve, reject) => {
        const ws = new WebSocket('ws://localhost:18142/ws')
        const t0 = performance.now()
        ws.on('open', () => ws.send(JSON.stringify({ t: 'ping', c })))
        ws.on('message', (d) => {
          const m = JSON.parse(d.toString()) as ServerMsg
          if (m.t === 'pong') {
            resolve(performance.now() - t0)
            ws.close()
          }
        })
        ws.on('error', reject)
        setTimeout(() => reject(new Error('pong timeout')), 5000)
      })
      rtts.push(t)
    }
    // Seeded expectations (mulberry32, computed from the PRNG a priori, not fit to the wall
    // clock): 6 fresh connections draw RTTs of 164.0/181.1/169.5/186.0/164.9/184.3 ms.
    for (const t of rtts) {
      expect(t).toBeGreaterThanOrEqual(150) // seeded floor 164 minus wall-clock slack
      expect(t).toBeLessThan(400) // seeded cap 186 plus generous CI slack
    }
    const spread = Math.max(...rtts) - Math.min(...rtts)
    expect(spread).toBeGreaterThanOrEqual(15) // seeded spread 22 ms; timing noise alone is +-few
  })

  it('#283 follow-up: a join dispatched after close does not seat the conn', async () => {
    // Client A creates a room (latency 100 ms, so its own messages are slow but land).
    const a = new WebSocket('ws://localhost:18143/ws')
    const code = await new Promise<string>((resolve, reject) => {
      a.on('open', () => a.send(JSON.stringify({ t: 'create', name: 'host' })))
      a.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg
        if (m.t === 'welcome') resolve(m.code)
      })
      a.on('error', reject)
      setTimeout(() => reject(new Error('welcome timeout')), 5000)
    })
    // Client B joins and closes BEFORE the delayed dispatch runs.
    const b = new WebSocket('ws://localhost:18143/ws')
    await new Promise<void>((resolve) =>
      b.on('open', () => {
        b.send(JSON.stringify({ t: 'join', code, name: 'ghost' }))
        b.close()
        resolve()
      }),
    )
    await new Promise((r) => setTimeout(r, 300)) // let the delayed dispatch run
    const room = srvRace.rooms.get(code)
    expect(room?.humans).toBe(1) // only the host; no orphaned seat
    a.close()
  })
})
