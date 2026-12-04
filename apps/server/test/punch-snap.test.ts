import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ServerMsg } from '@duztech/protocol'
import { startServer } from '../src/server'

let srv: ReturnType<typeof startServer>
const PORT = 18124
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

describe('punch snapshot seam (#7, real websockets)', () => {
  // The client camera renders the sim punch it reads from these snapshot fields.
  it('snapshots carry the USP view punch after a shot (CT spawns with the USP)', async () => {
    const a = await client()
    a.send({ t: 'create', name: 'PunchCT' })
    const w = (await a.next((m) => m.t === 'welcome')) as Extract<ServerMsg, { t: 'welcome' }>
    a.send({ t: 'bots', T: 1, CT: 0 })
    a.send({ t: 'team', team: 'CT' })
    await a.next(
      (m) =>
        m.t === 'snap' &&
        !m.waiting &&
        m.tick >= m.freezeUntil &&
        m.players.some((p) => p.id === w.id && p.alive),
      12000,
    )
    let seq = 1
    const iv = setInterval(
      () =>
        a.send({
          t: 'input',
          cmds: [
            { ...cmd(seq++), fire: true },
            { ...cmd(seq++), fire: true },
          ],
        }),
      50,
    )
    await new Promise((r) => setTimeout(r, 900))
    clearInterval(iv)
    const mine = a.msgs
      .filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')
      .map((m) => m.players.find((p) => p.id === w.id))
    expect(mine.some((p) => p?.weapon === 'usp' && p.punchPitch >= 1)).toBe(true)
    a.ws.close()
  }, 20000)
})
