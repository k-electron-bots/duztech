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
  it('host and friend pick teams; the match waits until both teams have a player', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    expect(w.code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/)
    expect(w.host).toBe(true)
    a.send({ t: 'bots', T: 0, CT: 0 })
    const b = await client()
    b.send({ t: 'join', code: w.code, name: 'Friend' })
    const wb = (await b.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    expect(wb.host).toBe(false)
    // Host picks T: match must NOT start with CT empty (bots are off).
    a.send({ t: 'team', team: 'T' })
    const waiting = (await a.next(
      (m) => m.t === 'snap' && m.players.some((p) => p.id === w.id),
      3000,
    )) as Extract<ServerMsg, { t: 'snap' }>
    expect(waiting.waiting).toBe(true)
    // Friend picks CT: the gate opens on the chosen sides, no auto-balance.
    b.send({ t: 'team', team: 'CT' })
    const started = (await b.next(
      (m) => m.t === 'snap' && !m.waiting && m.players.length === 2,
    )) as Extract<ServerMsg, { t: 'snap' }>
    expect(started.players.map((p) => p.team).sort()).toEqual(['CT', 'T'])
    expect(started.freezeUntil).toBeGreaterThan(started.tick)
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
    a.send({ t: 'bots', T: 0, CT: 1 })
    a.send({ t: 'team', team: 'T' })
    const first = (await a.next(
      (m) =>
        m.t === 'snap' &&
        !m.waiting &&
        m.tick >= m.freezeUntil &&
        m.players.some((p) => p.id === w.id && p.alive),
      12000,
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
  }, 20000)

  it('host can fill 5 bots a side and a joiner takes a bot slot instead of being refused', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', T: 5, CT: 5 })
    a.send({ t: 'team', team: 'T' })
    const full = (await a.next((m) => m.t === 'snap' && m.players.length === 11)) as Extract<
      ServerMsg,
      { t: 'snap' }
    >
    expect(full.players.filter((p) => p.team === 'T')).toHaveLength(6)
    const b = await client()
    b.send({ t: 'join', code: w.code, name: 'Late' })
    await b.next((m) => m.t === 'welcome')
    b.send({ t: 'team', team: 'T' })
    const after = (await b.next(
      (m) => m.t === 'snap' && m.players.some((p) => p.name === 'Late'),
    )) as Extract<ServerMsg, { t: 'snap' }>
    expect(after.players.length).toBe(11) // the joiner on a full side kicked a bot [R bot_auto_vacate]
    expect(after.players.filter((p) => p.team === 'T')).toHaveLength(6)
    expect(after.players.filter((p) => !p.bot)).toHaveLength(2)
    expect(after.players.find((p) => p.name === 'Late')?.team).toBe('T')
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
