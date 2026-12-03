import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

let srv: ReturnType<typeof startServer>
const PORT = 18123
beforeAll(() => {
  srv = startServer(PORT)
})
afterAll(() => srv.stop())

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

describe('server seam (real websockets)', () => {
  it('host creates a room, a friend joins by code, both get snapshots with teams balanced', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    expect(w.code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/)
    expect(w.host).toBe(true)
    const b = await client()
    b.send({ t: 'join', code: w.code, name: 'Friend' })
    const wb = (await b.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    expect(wb.host).toBe(false)
    const snap = (await b.next((m) => m.t === 'snap' && m.players.length === 2)) as Extract<
      ServerMsg,
      { t: 'snap' }
    >
    expect(snap.players.map((p) => p.team).sort()).toEqual(['CT', 'T'])
    a.ws.close()
    b.ws.close()
  })

  it('unknown room code gives an error, bad payloads are rejected', async () => {
    const a = await client()
    a.send({ t: 'join', code: 'BBBBB', name: 'x' })
    expect((await a.next((m) => m.t === 'error')) as { message: string }).toMatchObject({
      message: expect.stringContaining('No room'),
    })
    a.ws.send('garbage')
    await a.next((m) => m.t === 'error' && m.message === 'bad message')
    a.ws.close()
  })

  it('applies input: a player holding forward moves and the ack advances', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Mover' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    const first = (await a.next(
      (m) => m.t === 'snap' && m.players.some((p) => p.id === w.id && p.alive),
    )) as Extract<ServerMsg, { t: 'snap' }>
    const p0 = first.players.find((p) => p.id === w.id)?.pos
    if (!p0) throw new Error('p0 missing')
    const yaw = first.players.find((p) => p.id === w.id)?.yaw
    let seq = 1
    const iv = setInterval(
      () =>
        a.send({
          t: 'input',
          cmds: [
            cmd(seq++, { forward: 1, yaw }),
            cmd(seq++, { forward: 1, yaw }),
            cmd(seq++, { forward: 1, yaw }),
          ],
        }),
      50,
    )
    await new Promise((r) => setTimeout(r, 900))
    clearInterval(iv)
    const last = [...a.msgs].reverse().find((m) => m.t === 'snap') as Extract<
      ServerMsg,
      { t: 'snap' }
    >
    const p1 = last.players.find((p) => p.id === w.id)?.pos
    if (!p1) throw new Error('p1 missing')
    expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])).toBeGreaterThan(80)
    expect(last.ack).toBeGreaterThan(30)
    a.ws.close()
  })

  it('host can fill 6v6 with bots and a joiner takes a bot slot instead of being refused', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', perTeam: 6 })
    const full = (await a.next((m) => m.t === 'snap' && m.players.length === 12)) as Extract<
      ServerMsg,
      { t: 'snap' }
    >
    expect(full.players.filter((p) => p.team === 'T')).toHaveLength(6)
    const b = await client()
    b.send({ t: 'join', code: w.code, name: 'Late' })
    await b.next((m) => m.t === 'welcome')
    const after = (await b.next(
      (m) => m.t === 'snap' && m.players.some((p) => p.name === 'Late'),
    )) as Extract<ServerMsg, { t: 'snap' }>
    expect(after.players.length).toBe(12)
    expect(after.players.filter((p) => !p.bot)).toHaveLength(2)
    a.ws.close()
    b.ws.close()
  })

  it('caps rooms at 3', async () => {
    const cs = []
    for (let i = 0; i < 4; i++) {
      const c = await client()
      c.send({ t: 'create', name: `h${i}` })
      cs.push(c)
    }
    await new Promise((r) => setTimeout(r, 400))
    const errs = cs.flatMap((c) => c.msgs.filter((m) => m.t === 'error'))
    expect(errs.length).toBeGreaterThanOrEqual(1)
    for (const c of cs) c.ws.close()
  })
})
