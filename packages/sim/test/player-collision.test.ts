import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { type PlayerBox, type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'

// Rows 1.133/1.134 (spec 006 slice 1), rig-verified numbers: other players are solid hulls.
// Walking into a standing player stops dead at a centre gap of 32.04; landing on a head rests at
// head origin + 72.02 with ground = that player; no push-out of an overlap; teammates and enemies
// are equally solid (the sim has no team in the move step, so every box blocks).
const bsp = loadArena().bsp
const FLOOR = -64
const run: UserCmd = {
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 0,
  pitch: 0,
}
const idle: UserCmd = { ...run, forward: 0 }
const box = (x: number, y = -416, z = FLOOR, ducked = false, id = 2): PlayerBox => ({
  id,
  pos: [x, y, z],
  ducked,
})

describe('player-vs-player body blocking (rig 12-04)', () => {
  it('walking into a standing player stops at a centre gap of 32.04 with velocity zeroed', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2200)
    for (let i = 0; i < 200; i++) stepPlayer(bsp, m, run, 250, undefined, [b])
    expect(b.pos[0] - m.pos[0]).toBeGreaterThan(32.0)
    expect(b.pos[0] - m.pos[0]).toBeLessThan(32.05)
    expect(m.vel[0]).toBeCloseTo(0, 1)
  })
  it('the same walk with nobody there passes the spot', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    for (let i = 0; i < 200; i++) stepPlayer(bsp, m, run, 250)
    expect(m.pos[0]).toBeGreaterThan(-2200)
  })
  it('a player beside the path (gap over 32 in y) does not block', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2200, -416 + 33)
    for (let i = 0; i < 200; i++) stepPlayer(bsp, m, run, 250, undefined, [b])
    expect(m.pos[0]).toBeGreaterThan(-2200)
  })
  it('an overlapping pair stays overlapped: no push-out, input does not move the mover', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    for (let i = 0; i < 100; i++) stepPlayer(bsp, m, run, 250, undefined, [b])
    expect(m.pos[0]).toBeCloseTo(-2300, 3)
    expect(m.pos[1]).toBeCloseTo(-416, 3)
  })
})

describe('standing on a head (rig 12-04)', () => {
  it('lands at head origin + 72.02 grounded on that player, with the fall velocity kept for damage', () => {
    const b = box(-2300)
    const m = newPlayerMove([-2300, -416, FLOOR + 72 + 100], 0)
    let landed = 0
    for (let i = 0; i < 120; i++) {
      stepPlayer(bsp, m, idle, 250, undefined, [b])
      if (m.landed > 0) landed = m.landed
    }
    expect(m.pos[2] - b.pos[2]).toBeGreaterThan(72.0)
    expect(m.pos[2] - b.pos[2]).toBeLessThan(72.05)
    expect(m.onGround).toBe(true)
    expect(m.groundEntity).toBe(2)
    expect(landed).toBeGreaterThan(200) // same fall path as the world: fall damage applies in Game.land
  })
  it('a ducked player is a 36 high box: the faller rests at 36.02', () => {
    const b = box(-2300, -416, FLOOR, true)
    const m = newPlayerMove([-2300, -416, FLOOR + 36 + 80], 0)
    for (let i = 0; i < 120; i++) stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(m.pos[2] - b.pos[2]).toBeGreaterThan(36.0)
    expect(m.pos[2] - b.pos[2]).toBeLessThan(36.05)
  })
  it('is not carried: when the head moves 32+ away in x the standing player falls to the world', () => {
    const b = box(-2300)
    const m = newPlayerMove([-2300, -416, FLOOR + 72], 0)
    for (let i = 0; i < 60; i++) stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(m.groundEntity).toBe(2)
    const x0 = m.pos[0]
    b.pos[0] += 31.9
    stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(m.onGround).toBe(true) // still within the 32 hull overlap
    b.pos[0] += 0.2
    for (let i = 0; i < 120; i++) stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(m.pos[0]).toBeCloseTo(x0, 3)
    expect(m.pos[2]).toBeCloseTo(FLOOR, 1)
    expect(m.groundEntity ?? null).toBeNull()
  })
})

describe('Game wiring: who is solid', () => {
  const setup = (bAlive: boolean) => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'T') // a teammate: equally solid
    g.step()
    g.freezeUntilTick = 0
    a.move.pos = [-2300, -416, FLOOR]
    b.move.pos = [-2200, -416, FLOOR]
    b.alive = bAlive
    for (let i = 0; i < 200; i++) {
      a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0 } }
      g.step()
    }
    return { a, b }
  }
  it('a living teammate blocks a walking player in the full game step', () => {
    const { a, b } = setup(true)
    expect(a.move.pos[0]).toBeLessThan(b.move.pos[0] - 31.9)
  })
  it('a dead player does not block', () => {
    const { a } = setup(false)
    expect(a.move.pos[0]).toBeGreaterThan(-2200)
  })
})
