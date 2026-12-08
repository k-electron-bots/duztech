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

// Row 1.133 sweep 12-05 (pm_shared.cpp PM_CheckStuck :1711-1826): the rig's "overlap never
// resolves" held because the rig only ever fed fmove - the engine's only real escape from a
// player overlap is the flail grid, gated on cmd.buttons & (IN_JUMP|IN_DUCK|IN_ATTACK) with the
// blocking entity a player (:1794-1824): z = 0..72 step 18 (outer), x then y in {-8,0,+8}, first
// spot where PM_TestPlayerPosition is free teleports the origin. The 54-entry stuck table
// (:1693-1791) is +-0.125 network-precision nudges (dead code for exact origins) and the 0.05 s
// PM_CHECKSTUCK_MINTIME gate only throttles retries, so neither is ported.
describe('flail unstick from a player overlap (pm_shared.cpp:1794-1824)', () => {
  it('jump while overlapped teleports to the first free grid spot (z outer: x-8 y-8 at z+72 for a 16u overlap)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    stepPlayer(bsp, m, { ...idle, jump: true }, 250, undefined, [b])
    expect(overlaps(m, b)).toBe(false)
    expect(m.pos[0]).toBeCloseTo(-2308, 1)
    expect(m.pos[1]).toBeCloseTo(-424, 1)
    // The frame continues after the teleport (as the reference's PM_PlayerMove does): standing on
    // the head is ground, so the same frame's IN_JUMP fires one jump frame (+2.643) off it.
    expect(m.pos[2]).toBeCloseTo(FLOOR + 72 + 2.643, 1)
  })
  it('duck while overlapped escapes the same way', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    stepPlayer(bsp, m, { ...idle, duck: true }, 250, undefined, [b])
    expect(overlaps(m, b)).toBe(false)
  })
  it('attack while overlapped escapes the same way (IN_ATTACK is in the source gate)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    stepPlayer(bsp, m, { ...idle, attack: true } as UserCmd, 250, undefined, [b])
    expect(overlaps(m, b)).toBe(false)
  })
  it('a 24u overlap escapes at ground level (x+8 candidate reaches the 32u touch boundary, z stays 0)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 24)
    stepPlayer(bsp, m, { ...idle, jump: true }, 250, undefined, [b])
    expect(overlaps(m, b)).toBe(false)
    // Same-frame jump off the floor after the ground-level escape (+2.643, see the head test).
    expect(m.pos[2]).toBeCloseTo(FLOOR + 2.643, 1)
  })
  it('movement keys alone still never resolve an overlap (the rig result stands)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    for (let i = 0; i < 100; i++) stepPlayer(bsp, m, run, 250, undefined, [b])
    expect(m.pos[0]).toBeCloseTo(-2300, 3)
  })
  it('a jump on open floor is a normal jump: no grid teleport (x/y unmoved)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    stepPlayer(bsp, m, { ...idle, jump: true }, 250, undefined, [box(-1800)])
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
  // ENTITY domain (row 1.325): a ducked player's box is 50 tall (mins -18, maxs +32, [R] util.h:86-87; the rig duel/duck-hull brush cells are consistent with it: a ducked entity passes a 52 ceiling and
  // blocks 48 and 50, measured against a brush, not against a player). This replaces an earlier 36.02 pin that took the world hull 3 height (36) for the entity box; no rig row backed 36.02.
  it('ENTITY: a ducked player is a 50 high box: the faller rests at 50.02', () => {
    const b = box(-2300, -416, FLOOR, true)
    const m = newPlayerMove([-2300, -416, FLOOR + 50 + 80], 0)
    for (let i = 0; i < 120; i++) stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(m.pos[2] - b.pos[2]).toBeGreaterThan(50.0)
    expect(m.pos[2] - b.pos[2]).toBeLessThan(50.05)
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

const overlaps = (a: { pos: number[] }, b: { pos: number[] }) =>
  Math.abs((a.pos[0] as number) - (b.pos[0] as number)) < 31.99 &&
  Math.abs((a.pos[1] as number) - (b.pos[1] as number)) < 31.99 &&
  Math.abs((a.pos[2] as number) - (b.pos[2] as number)) < 71.99

describe('review round (#140): robustness and wiring', () => {
  it('the gap is measured along the face normal: a shallow 5 degree approach slides along the face, gap pinned, never stuck', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 5)
    const b = box(-2200)
    const cmd = { ...run, yaw: 5 }
    let yPrev = m.pos[1]
    for (let i = 0; i < 400; i++) {
      stepPlayer(bsp, m, cmd, 250, undefined, [b])
      expect(overlaps(m, b)).toBe(false)
      if (i > 60) {
        expect(m.pos[1]).toBeGreaterThan(yPrev) // still sliding, not frozen
        expect(b.pos[0] - m.pos[0]).toBeCloseTo(32.03125, 4) // sits exactly at the face
      }
      yPrev = m.pos[1]
    }
  })
  it('a ducked mover is blocked at the same x,y gap and rests on a head at its own hull height', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    m.ducked = true
    m.ducking = true
    const b = box(-2200)
    const duck = { ...run, duck: true }
    for (let i = 0; i < 300; i++) stepPlayer(bsp, m, duck, 250, undefined, [b])
    expect(b.pos[0] - m.pos[0]).toBeGreaterThan(32.0)
    expect(b.pos[0] - m.pos[0]).toBeLessThan(32.05)
  })
  it('a ducked mover drops through the standing-height zone: lands on a head at head + 72.03', () => {
    const b = box(-2300)
    const m = newPlayerMove([-2300, -416, FLOOR + 72 + 60], 0)
    m.ducked = true
    m.ducking = true
    for (let i = 0; i < 120; i++) stepPlayer(bsp, m, { ...idle, duck: true }, 250, undefined, [b])
    expect(m.pos[2] - b.pos[2]).toBeGreaterThan(72.0)
    expect(m.pos[2] - b.pos[2]).toBeLessThan(72.05)
  })
  it('300 frames overlapped, then the other dies: no vertical velocity growth, no onGround change', () => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const b = box(-2300 + 16)
    for (let i = 0; i < 5; i++) stepPlayer(bsp, m, idle, 250)
    const onGround = m.onGround
    for (let i = 0; i < 300; i++) stepPlayer(bsp, m, run, 250, undefined, [b])
    expect(m.vel[2]).toBe(0)
    expect(m.onGround).toBe(onGround)
    // the other dies: the mover walks away freely
    for (let i = 0; i < 100; i++) stepPlayer(bsp, m, run, 250)
    expect(m.pos[0]).toBeGreaterThan(-2300 + 50)
  })
  it('an airborne mover overlapped by a player keeps falling-state sane (no vertical blow-up)', () => {
    const m = newPlayerMove([-2300, -416, FLOOR + 30], 0)
    const b = box(-2300 + 10)
    for (let i = 0; i < 100; i++) stepPlayer(bsp, m, idle, 250, undefined, [b])
    expect(Math.abs(m.vel[2])).toBeLessThan(1000)
    expect(Number.isFinite(m.pos[2])).toBe(true)
  })
})

describe('review round (#140): Game level', () => {
  it('mixed T and CT block each other', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    g.freezeUntilTick = 0
    a.move.pos = [-2300, -416, FLOOR]
    b.move.pos = [-2200, -416, FLOOR]
    for (let i = 0; i < 200; i++) {
      a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0 } }
      g.step()
    }
    expect(a.move.pos[0]).toBeLessThan(b.move.pos[0] - 31.9)
  })
  it('landing on a head costs the same fall damage as the world, the lower player takes none', () => {
    const run1 = (onHead: boolean) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const a = g.addPlayer(1, 'a', 'T')
      const b = g.addPlayer(2, 'b', 'CT')
      g.step()
      g.freezeUntilTick = 0
      b.move.pos = onHead ? [-2300, -416, FLOOR] : [3000, 3000, 3000]
      a.move.pos = [-2300, -416, (onHead ? FLOOR + 72 : FLOOR) + 328]
      a.move.onGround = false
      const hpB = b.health
      for (let i = 0; i < 300; i++) g.step()
      return { a: a.health, b: b.health, hpB }
    }
    const head = run1(true)
    const world = run1(false)
    expect(head.a).toBe(world.a)
    expect(head.a).toBeLessThan(100)
    expect(head.b).toBe(head.hpB)
  })
  it('a 6v6 round restart leaves nobody overlapped', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    for (let i = 1; i <= 6; i++) g.addPlayer(i, `t${i}`, 'T')
    for (let i = 7; i <= 12; i++) g.addPlayer(i, `c${i}`, 'CT')
    g.step()
    for (let r = 0; r < 3; r++) {
      g.startRound()
      const ps = [...g.players.values()].filter((p) => p.alive)
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++)
          expect(overlaps((ps[i] as (typeof ps)[0]).move, (ps[j] as (typeof ps)[0]).move)).toBe(
            false,
          )
    }
  })
})

// ENTITY domain, mover side (row 1.325). Label: [R] util.h:86-87, consistent with the rig duck-hull brush boundary (measured against a runtime brush, NOT against a player); no
// rig cell measures this mover box against another player. The mover's own box against another player is 72 tall on the standing hull and 50 tall on the duck hull (usehull 3,
// mins -18 / maxs +32 as an entity), while its WORLD collision stays hull 3 = 36 tall (bsp.ts). A floating player box whose underside is 45 above the floor blocks a ducked
// mover (50 > 45, was 36 < 45 and passed) and a standing one; at 55 the ducked mover (50 < 55) passes and the standing one (72 > 55) is blocked.
describe('mover box height against a player (ENTITY domain, row 1.325)', () => {
  const walkInto = (gap: number, ducked: boolean): number => {
    const m = newPlayerMove([-2300, -416, FLOOR], 0)
    const duckCmd = { ...idle, duck: ducked }
    for (let i = 0; i < 80; i++) stepPlayer(bsp, m, duckCmd, 250) // settle (and finish the duck)
    expect(m.ducked).toBe(ducked)
    const b = box(-2200, -416, FLOOR + gap)
    for (let i = 0; i < 200; i++) stepPlayer(bsp, m, { ...run, duck: ducked }, 250, undefined, [b])
    return m.pos[0]
  }
  it('underside 45 above the floor: a ducked mover (top 50) is blocked at the 32.03 face', () => {
    expect(-2200 - walkInto(45, true)).toBeCloseTo(32.03125, 4)
  })
  it('underside 45: a standing mover (top 72) is blocked too', () => {
    expect(-2200 - walkInto(45, false)).toBeCloseTo(32.03125, 4)
  })
  it('underside 55: a ducked mover (top 50) walks under it', () => {
    expect(walkInto(55, true)).toBeGreaterThan(-2200)
  })
  it('underside 55: a standing mover (top 72) is blocked', () => {
    expect(-2200 - walkInto(55, false)).toBeCloseTo(32.03125, 4)
  })
})
