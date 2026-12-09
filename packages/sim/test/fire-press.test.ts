import { describe, expect, it } from 'vitest'
import { Game, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Issue #37: a release + re-press between two ticks after a fire=true tick used to read as "still held",
// so the semi-auto trigger edge was lost. A per-cmd press count carries every press edge to the sim.
const setup = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  for (let i = 0; i < 80; i++) g.step() // past the 0.75 s deploy delay (issue #39)
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1450, -500, -64]
  a.health = 100000
  const e = g.eyePos(b)
  const dx = a.move.pos[0] - e[0]
  const dy = a.move.pos[1] - e[1]
  const dz = a.move.pos[2] + 50 - e[2]
  const aim = {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
  const run = (over: Partial<PlayerInput>) => {
    b.input = { ...b.input, cmd: { ...b.input.cmd, ...aim }, ...over }
    let shots = 0
    for (const ev of g.step()) if (ev.t === 'shot') shots++
    return shots
  }
  return { g, run }
}

describe('fire press edge (issue #37)', () => {
  it('a held trigger with no press edge does not re-fire a semi-auto pistol', () => {
    const { run } = setup()
    expect(run({ fire: true, firePresses: 1 })).toBe(1)
    let more = 0
    for (let i = 0; i < 80; i++) more += run({ fire: true, firePresses: 0 })
    expect(more).toBe(0)
  })

  it('release + re-press between ticks (fire true on both, 1 press on the second) fires again', () => {
    const { run } = setup()
    expect(run({ fire: true, firePresses: 1 })).toBe(1)
    for (let i = 0; i < 60; i++) run({ fire: true, firePresses: 0 }) // past the refire delay
    expect(run({ fire: true, firePresses: 1 })).toBe(1)
  })

  it('a press while the weapon is still cooling down calls nothing; the hold fires when the gate opens (semi counter, ruling 1)', () => {
    // The refused press calls nothing (no counter bump). Its implied inter-tick release zeroed
    // the counter (weapons.cpp ItemPostFrame, pistols), so the first held frame after the gate
    // opens fires (counter 0 -> 1, the s0-l1 rule, judge 12-08 ruling 1) and the rest of the
    // hold bumps and refuses: exactly one late shot, from the hold, not a queued press.
    const { run } = setup()
    expect(run({ fire: true, firePresses: 1 })).toBe(1)
    expect(run({ fire: true, firePresses: 1 })).toBe(0)
    let late = 0
    for (let i = 0; i < 60; i++) late += run({ fire: true, firePresses: 0 })
    expect(late).toBe(1)
  })
})
