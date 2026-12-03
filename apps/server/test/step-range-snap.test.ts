import { describe, expect, it } from 'vitest'
import type { ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'

// Row 1.51 review: step events go only to seats within the engine's normal attenuation range
// ([R] ATTN_NORM 0.8 over the 1000 u nominal clip distance = 1250 u). Sound locality: far seats
// never received a footstep in the reference either. Not an anti-cheat claim.
const steps = (ms: ServerMsg[], id: number) =>
  ms
    .filter((m): m is Extract<ServerMsg, { t: 'snap' }> => m.t === 'snap')
    .flatMap((m) => m.events)
    .filter((e) => e.t === 'step' && e.id === id)

const cmd = (seq: number, yaw: number) => ({
  seq,
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw,
  pitch: 0,
  fire: false,
  reload: false,
  scope: false,
  slot: 2,
  viewTick: 0,
})

// A live room with A on the open corridor spot, B placed at a chosen distance. A runs south
// (open toward y -512), which keeps the A-B distance near constant for the run's duration.
const mk = (bPos: [number, number, number]) => {
  const room = new Room('TEST', 5)
  const aMsgs: ServerMsg[] = []
  const bMsgs: ServerMsg[] = []
  const a = room.join('A', { send: (m) => aMsgs.push(m) }) as number
  const b = room.join('B', { send: (m) => bMsgs.push(m) }) as number
  room.setTeam(a, 'T')
  room.setTeam(b, 'CT')
  for (let i = 0; i < 1500 && room.game.phase !== 'live'; i++) room.tick()
  const pa = room.game.players.get(a)
  const pb = room.game.players.get(b)
  if (!pa?.alive || !pb?.alive) throw new Error('not live')
  pa.move.pos = [-2350, -416, -64]
  pb.move.pos = bPos
  for (let i = 0; i < 50; i++) room.tick()
  aMsgs.length = 0
  bMsgs.length = 0
  for (let i = 0; i < 60; i++) {
    room.pushInput(a, [cmd(i + 1, 270)])
    room.tick()
  }
  return { a, b, aMsgs, bMsgs }
}

describe('step event range cull (row 1.51)', () => {
  it('a seat 1200 u away hears the steps, as does the runner', () => {
    const { a, aMsgs, bMsgs } = mk([-1150, -416, -64]) // 1200 u east: inside 1250
    expect(steps(aMsgs, a).length).toBeGreaterThan(0)
    expect(steps(bMsgs, a).length).toBeGreaterThan(0)
  })
  it('a seat 1290 u away hears nothing', () => {
    const { a, aMsgs, bMsgs } = mk([-1152, -896, -64]) // ~1290 u: outside 1250
    expect(steps(aMsgs, a).length).toBeGreaterThan(0) // the runner still hears their own
    expect(steps(bMsgs, a)).toEqual([])
  })
})
