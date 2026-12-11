import type { NetEvent, ServerMsg } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { Room } from '../src/room'
import type { PlayerInput } from '@duztech/sim'

// Row 1.51, room seam: the server delivers step events only to seats within STEP_HEAR_RANGE
// (1250 u, [R] ATTN_NORM 0.8 over the engine's 1000 u nominal clip distance): sound locality,
// not an anti-cheat claim. These pins cover the boundary: 1249 u receives, 1251 u does not.
type Step = Extract<NetEvent, { t: 'step' }>

const setup = () => {
  const snaps = new Map<number, NetEvent[]>()
  const seat = (name: string) => {
    let id = 0
    const conn = {
      send(m: ServerMsg) {
        if (m.t === 'snap') snaps.set(id, [...(snaps.get(id) ?? []), ...m.events])
      },
    }
    id = room.join(name, conn) as number
    return id
  }
  const room = new Room('STLOC', 5, () => 0)
  const runner = seat('runner')
  const near = seat('near')
  const far = seat('far')
  room.setTeamMax(2)
  room.setTeam(runner, 'T')
  room.setTeam(near, 'CT')
  room.setTeam(far, 'CT')
  room.game.awaitingStart = false
  const g = room.game
  const pr = g.players.get(runner)
  const pn = g.players.get(near)
  const pf = g.players.get(far)
  if (!pr || !pn || pf === undefined || !pf) throw new Error('x')
  // Round start resets positions, so warm up first, then place.
  for (let i = 0; i < 80; i++) room.tick()
  pr.move.pos = [-2300, -416, -64]
  pn.move.pos = [-2300 + 1246, -416, -64] // 1246 u + <=2.5 u/tick emission drift: inside the range
  pf.move.pos = [-2300 + 1254, -416, -64] // 1254 u + <=2.5 u/tick emission drift: outside
  return { room, snaps, runner, near, far, pr }
}

const stepsFor = (evs: NetEvent[] | undefined, id: number) =>
  (evs ?? []).filter((e): e is Step => e.t === 'step' && e.id === id)

describe('step event locality (row 1.51, STEP_HEAR_RANGE 1250)', () => {
  it('a seat 1246 u away receives the step; a seat 1254 u away does not', () => {
    const { room, snaps, runner, near, far, pr } = setup()
    // Pin a fixed running speed at a fixed position: the step rule keys on speed and onGround,
    // not displacement, so the distances at emission are exact.
    for (let i = 0; i < 120; i++) {
      pr.move.pos = [-2300, -416, -64]
      pr.move.vel = [250, 0, 0]
      pr.move.onGround = true
      const s = room.game.players.get(runner)
      if (s) s.input = { ...s.input, cmd: { ...s.input.cmd } } as PlayerInput
      room.tick()
    }
    const nearSteps = stepsFor(snaps.get(near), runner)
    const farSteps = stepsFor(snaps.get(far), runner)
    expect(nearSteps.length).toBeGreaterThan(0)
    expect(farSteps).toHaveLength(0)
    // The runner's own seat always hears itself (not part of the range filter).
    expect(stepsFor(snaps.get(runner), runner).length).toBeGreaterThan(0)
  })
})
