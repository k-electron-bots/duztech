import { describe, expect, it } from 'vitest'
import { type UserCmd, newPlayerMove, stepPlayer } from '../src/movement'
import { LARGE_FLINCH_SPEED_GATE, shouldDoLargeFlinch, takeDamageImpulse } from '../src/damage'
import { loadArena } from '../src/maps/arena'
import { Game } from '../src/game'

// Row 1.130 (hit slowdown / tagging). Verbatim source recovered from the reference:
//  - TakeDamageImpulse: velocity += normalize(victim.origin - attacker.origin) * knockback;
//    m_flVelocityModifier = modifier (assigned, and only when nonzero).
//  - TakeDamage: small hit (no large flinch) -> impulse(0, 0.5). Large flinch at speed < 300 ->
//    impulse(170, 0.65). Large flinch at speed >= 300 applies NO impulse at all.
//  - PreThink (player.cpp:4777-4786): on the ground, when modifier < 1: modifier += 0.01 FIRST,
//    then velocity *= the already-incremented modifier; clamped to 1 after.
// Rig series (row 1.130): running 250 -> hit chops to ~110 (x0.44), settles ~39 (15.5% floor)
// while input held, full speed again ~62 ticks after the last hit.
const bsp = loadArena().bsp
const FLOOR = -64
const START: [number, number, number] = [-2300, -416, FLOOR]
const runEast: UserCmd = {
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw: 90,
  pitch: 0,
}
const idle: UserCmd = { ...runEast, forward: 0 }
const speed2d = (v: readonly number[]) => Math.hypot(v[0], v[1])

const runner = () => {
  const m = newPlayerMove([...START])
  for (let i = 0; i < 120; i++) stepPlayer(bsp, m, runEast, 250)
  return m
}

describe('hit slowdown (row 1.130)', () => {
  it('a runner reaches ~250 u/s in the harness', () => {
    const m = runner()
    expect(speed2d(m.vel)).toBeGreaterThan(240)
  })

  it('PreThink: on the ground the modifier increments FIRST, then scales velocity (0.65 -> x0.66)', () => {
    const m = runner()
    m.velMod = 0.65
    const before = speed2d(m.vel)
    // no input so accelerate adds nothing this step; friction applies to both arms equally
    const c = runner()
    c.velMod = 1
    stepPlayer(bsp, m, idle, 250)
    stepPlayer(bsp, c, idle, 250)
    expect(m.velMod).toBeCloseTo(0.66, 6)
    expect(speed2d(m.vel) / speed2d(c.vel)).toBeCloseTo(0.66, 2)
  })

  it('PreThink does not touch an airborne player', () => {
    const m = runner()
    m.velMod = 0.65
    m.onGround = false
    const before = [...m.vel]
    stepPlayer(bsp, m, idle, 250)
    expect(m.velMod).toBe(0.65)
    expect(m.vel[0]).toBeCloseTo(before[0], 4) // air drag only; no x0.66 scale
  })

  it('the modifier recovers +0.01/tick and clamps at 1', () => {
    const m = runner()
    m.velMod = 0.65
    for (let i = 0; i < 40; i++) stepPlayer(bsp, m, idle, 250)
    expect(m.velMod).toBe(1)
  })

  it('large-flinch impulse: knockback along normalize(victim - attacker) * 170, modifier 0.65', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    a.move.pos = [-2400, -416, FLOOR]
    b.move.pos = [-2300, -416, FLOOR]
    b.move.vel = [0, 0, 0]
    takeDamageImpulse(a, b, 170, 0.65)
    expect(b.move.vel[0]).toBeCloseTo(170, 3) // away from the attacker (+x)
    expect(b.move.vel[1]).toBeCloseTo(0, 3)
    expect(b.move.velMod).toBe(0.65)
  })

  it('small-hit impulse: no knockback force, modifier 0.5', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    b.move.vel = [0, 0, 0]
    takeDamageImpulse(a, b, 0, 0.5)
    expect(speed2d(b.move.vel)).toBeCloseTo(0, 6)
    expect(b.move.velMod).toBe(0.5)
  })

  it('rig outcome: a 250 u/s runner hit by the large branch chops below ~115 within 2 ticks', () => {
    const m = runner()
    // knockback along normalize(victim - attacker), here opposing the run direction
    // Reference ordering: the hit lands during the attacker's frame, after the victim's
    // PreThink already ran, so the hit frame accelerates without the modifier scale; the
    // scale starts on the victim's next frame.
    const kb = 170 / speed2d(m.vel) // knockback opposing the run direction
    m.vel = [m.vel[0] - m.vel[0] * kb, m.vel[1] - m.vel[1] * kb, m.vel[2]]
    stepPlayer(bsp, m, runEast, 250) // hit frame: no scale yet
    m.velMod = 0.65
    stepPlayer(bsp, m, runEast, 250) // first scaled frame
    const s1 = speed2d(m.vel)
    expect(s1).toBeLessThan(125) // rig frame 1: 110.7 (x0.44 of 250, +-15%)
    expect(s1).toBeGreaterThan(60)
    stepPlayer(bsp, m, runEast, 250)
    expect(speed2d(m.vel)).toBeLessThan(105) // rig frame 2: 83.7
  })

  it('rig outcome: settles near the ~15.5% floor (~39 u/s) while input stays held', () => {
    const m = runner()
    // Reference ordering: the hit lands during the attacker's frame, after the victim's
    // PreThink already ran, so the hit frame accelerates without the modifier scale; the
    // scale starts on the victim's next frame.
    const kb = 170 / speed2d(m.vel) // knockback opposing the run direction
    m.vel = [m.vel[0] - m.vel[0] * kb, m.vel[1] - m.vel[1] * kb, m.vel[2]]
    stepPlayer(bsp, m, runEast, 250) // hit frame: no scale yet
    m.velMod = 0.65
    const speeds: number[] = []
    for (let i = 0; i < 10; i++) {
      stepPlayer(bsp, m, runEast, 250)
      speeds.push(speed2d(m.vel))
    }
    expect(speeds[9]).toBeGreaterThan(25)
    expect(speeds[9]).toBeLessThan(55)
  })

  it('rig outcome: full speed again ~62 ticks (+-8) after the last hit', () => {
    const m = runner()
    // Reference ordering: the hit lands during the attacker's frame, after the victim's
    // PreThink already ran, so the hit frame accelerates without the modifier scale; the
    // scale starts on the victim's next frame.
    const kb = 170 / speed2d(m.vel) // knockback opposing the run direction
    m.vel = [m.vel[0] - m.vel[0] * kb, m.vel[1] - m.vel[1] * kb, m.vel[2]]
    stepPlayer(bsp, m, runEast, 250) // hit frame: no scale yet
    m.velMod = 0.65
    let ticks = 0
    for (let i = 0; i < 120; i++) {
      stepPlayer(bsp, m, runEast, 250)
      ticks = i + 1
      if (m.velMod >= 1 && speed2d(m.vel) > 245) break
    }
    expect(ticks).toBeGreaterThanOrEqual(54)
    expect(ticks).toBeLessThanOrEqual(70)
  })

  it('spawn resets the modifier to 1 (player.cpp:5853)', () => {
    expect(newPlayerMove([...START]).velMod).toBe(1)
  })
})
describe('shouldDoLargeFlinch (row 1.130, player.cpp:9372-9393, no random roll)', () => {
  it('a ducking victim never large-flinches, any weapon', () => {
    expect(shouldDoLargeFlinch(true, 'chest', 'ak47')).toBe(false)
  })
  it('a leg hit never large-flinches, any weapon', () => {
    expect(shouldDoLargeFlinch(false, 'legs', 'awp')).toBe(false)
  })
  it('listed weapons large-flinch on chest/head/stomach of a standing victim', () => {
    for (const w of [
      'scout',
      'aug',
      'sg550',
      'galil',
      'famas',
      'awp',
      'm3',
      'm4a1',
      'g3sg1',
      'deagle',
      'sg552',
      'ak47',
    ])
      expect(shouldDoLargeFlinch(false, 'chest', w)).toBe(true)
    expect(shouldDoLargeFlinch(false, 'head', 'm4a1')).toBe(true)
    expect(shouldDoLargeFlinch(false, 'stomach', 'ak47')).toBe(true)
  })
  it('every other weapon small-flinches (pistols, SMGs, knife, machine gun)', () => {
    for (const w of [
      'glock',
      'usp',
      'knife',
      'mp5',
      'p228',
      'fiveseven',
      'elite',
      'mac10',
      'tmp',
      'ump45',
      'p90',
      'm249',
      'xm1014',
    ])
      expect(shouldDoLargeFlinch(false, 'chest', w)).toBe(false)
  })
  it('the 300 u/s speed gate constant is pinned (max run speed 250 makes it effectively always true)', () => {
    expect(LARGE_FLINCH_SPEED_GATE).toBe(300)
  })
})
