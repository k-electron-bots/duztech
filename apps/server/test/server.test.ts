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
    a.send({ t: 'bots', max: 6, fill: false })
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
    a.send({ t: 'bots', max: 1, fill: true })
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

  it('host fills both sides to the team max and a joiner takes a bot slot instead of being refused', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', max: 6, fill: true })
    a.send({ t: 'team', team: 'T' })
    const full = (await a.next((m) => m.t === 'snap' && m.players.length === 12)) as Extract<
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
    expect(after.players.length).toBe(12) // the joiner on a full side kicked a bot [R bot_auto_vacate]
    expect(after.players.filter((p) => p.team === 'T')).toHaveLength(6)
    expect(after.players.filter((p) => !p.bot)).toHaveLength(2)
    expect(after.players.find((p) => p.name === 'Late')?.team).toBe('T')
    a.ws.close()
    b.ws.close()
  })

  it('autobalance: host sends it with bots and the effect shows after a round; a non-host sender is ignored', async () => {
    srv.rooms.clear() // earlier tests' idle rooms would hit the 3-room cap
    const a = await client()
    a.send({ t: 'create', name: 'Host' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', max: 1, fill: true, autobalance: true })
    a.send({ t: 'team', team: 'T' })
    await a.next((m) => m.t === 'snap' && m.players.some((p) => p.bot), 12000) // the CT bot is in before the others join
    const others = []
    for (const name of ['Two', 'Three']) {
      const c = await client()
      c.send({ t: 'join', code: w.code, name })
      await c.next((m) => m.t === 'welcome')
      c.send({ t: 'team', team: 'T' })
      others.push(c)
    }
    const room = srv.rooms.get(w.code)
    if (!room) throw new Error('room missing')
    // 3 humans on T against 1 bot on CT: the match starts and that round is counted unbalanced
    await a.next((m) => m.t === 'snap' && !m.waiting && m.players.length === 4, 12000)
    expect(room.autoBalance).toBe(true)
    // a non-host sender cannot switch it off or change the bots
    others[0]?.send({ t: 'bots', max: 3, fill: false, autobalance: false })
    await new Promise((r) => setTimeout(r, 300))
    expect(room.autoBalance).toBe(true)
    expect(room.teamMax).toBe(1)
    expect(room.fillBotsOn).toBe(true)
    // the match began before the third human sat down: the next restart counts 3v1 as unbalanced, the one after moves
    room.game.startRound()
    room.game.startRound()
    // Balance moves the newest human to CT; with the team max at 1 the fill then prunes the CT bot.
    const snap = (await a.next(
      (m) =>
        m.t === 'snap' &&
        m.players.some((p) => p.name === 'Three' && p.team === 'CT') &&
        m.players.filter((p) => p.team === 'CT').length === 1,
      5000,
    )) as Extract<ServerMsg, { t: 'snap' }>
    expect(snap.players.filter((p) => p.team === 'T')).toHaveLength(2)
    expect(snap.players.find((p) => p.name === 'Host')?.team).toBe('T')
    a.ws.close()
    for (const c of others) c.ws.close()
  }, 25000)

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
