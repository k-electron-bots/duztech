import { describe, expect, it } from 'vitest'
import {
  LARGE_FLINCH_KNOCKBACK,
  LARGE_FLINCH_SPEED_GATE,
  LARGE_FLINCH_VEL_MOD,
  SMALL_HIT_VEL_MOD,
  shouldDoLargeFlinch,
  takeDamageImpulse,
} from '../src/damage'
import { Game, type PlayerInput } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer, type UserCmd } from '../src/movement'
import { weapon } from '../src/weapons'

// Row 1.130 (hit slowdown / tagging). Verbatim source-reads (judge relay 2026-12-03):
//  - TakeDamageImpulse: velocity += normalize(victim.origin - attacker.origin) * knockback;
//    the modifier is assigned only when nonzero. Reference Normalize of a zero vector is (0,0,1).
//  - TakeDamage: small hit (no large flinch) -> impulse(0, 0.5). Large flinch at full-velocity
//    length < 300 (player.cpp:1245) -> impulse(170, 0.65) (170 at player.cpp:1250). At >= 300
//    the large branch applies NO impulse (the animation still plays).
//  - PreThink (player.cpp:4777-4786): on the ground, mod += 0.01 FIRST, then velocity *= the
//    incremented mod; clamped at 1. Spawn resets to 1 (player.cpp:5853).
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
const speed3d = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2])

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
    const move = { vel: [0, 0, 0] as [number, number, number], velMod: 1 }
    takeDamageImpulse(
      [-2400, -416, FLOOR],
      [-2300, -416, FLOOR],
      move,
      LARGE_FLINCH_KNOCKBACK,
      LARGE_FLINCH_VEL_MOD,
    )
    expect(move.vel[0]).toBeCloseTo(LARGE_FLINCH_KNOCKBACK, 3) // away from the attacker (+x)
    expect(move.vel[1]).toBeCloseTo(0, 3)
    expect(move.vel[2]).toBeCloseTo(0, 3)
    expect(move.velMod).toBe(LARGE_FLINCH_VEL_MOD)
  })

  it('knockback is 3D: a height difference adds a z component (unnormalized/2D mutants fail)', () => {
    const move = { vel: [0, 0, 0] as [number, number, number], velMod: 1 }
    // attacker 30u west and 40u below: dir (0.6, 0, 0.8)
    takeDamageImpulse(
      [-2300 - 30, -416, FLOOR - 40],
      [-2300, -416, FLOOR],
      move,
      LARGE_FLINCH_KNOCKBACK,
      LARGE_FLINCH_VEL_MOD,
    )
    expect(move.vel[0]).toBeCloseTo(0.6 * LARGE_FLINCH_KNOCKBACK, 3)
    expect(move.vel[2]).toBeCloseTo(0.8 * LARGE_FLINCH_KNOCKBACK, 3)
  })

  it('reference Normalize of a zero vector is (0,0,1): coincident origins knock straight up', () => {
    const move = { vel: [0, 0, 0] as [number, number, number], velMod: 1 }
    takeDamageImpulse(
      [-2300, -416, FLOOR],
      [-2300, -416, FLOOR],
      move,
      LARGE_FLINCH_KNOCKBACK,
      LARGE_FLINCH_VEL_MOD,
    )
    expect(move.vel[0]).toBeCloseTo(0, 6)
    expect(move.vel[2]).toBeCloseTo(LARGE_FLINCH_KNOCKBACK, 6)
  })

  it('small-hit impulse: no knockback force, modifier 0.5; modifier 0 leaves the current value', () => {
    const move = { vel: [10, 0, 0] as [number, number, number], velMod: 0.9 }
    takeDamageImpulse([-2400, -416, FLOOR], [-2300, -416, FLOOR], move, 0, SMALL_HIT_VEL_MOD)
    expect(speed2d(move.vel)).toBeCloseTo(10, 6)
    expect(move.velMod).toBe(SMALL_HIT_VEL_MOD)
    takeDamageImpulse([-2400, -416, FLOOR], [-2300, -416, FLOOR], move, 0, 0)
    expect(move.velMod).toBe(SMALL_HIT_VEL_MOD) // unchanged
  })

  it('spawn resets the modifier to 1 (player.cpp:5853)', () => {
    expect(newPlayerMove([...START]).velMod).toBe(1)
  })
})

describe('shouldDoLargeFlinch (row 1.130, player.cpp:9372-9393, no random roll)', () => {
  it('a ducking victim never large-flinches, any weapon', () => {
    // Judge 12-08 CLOSED: the gate is the source's FL_DUCKING early-return (player.cpp:9374-9376);
    // source and rig capture cv-awp-s1 (MEASURED no knockback) agree.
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
      'glock18',
      'usp',
      'knife',
      'mp5',
      'p228',
      'fiveseven',
      'elites',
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

// Game-level: real bullets through the fire pipeline. T attacker id 1, CT victim id 2; the
// attacker is processed first, so the victim's own step runs AFTER the hit lands in the same
// tick (the rig run tag3 ordering). This frame ordering holds only when the attacker is
// processed before the victim (insertion order here); the opposite ordering would skip the
// modifier scale on the hit frame.
const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step() // both spawn
  return { g, a, b }
}
const aimAt = (
  g: Game,
  from: number,
  to: number,
  zOff: number,
): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] - e[1]
  const dz = t.move.pos[2] + zOff - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}
const setInput = (
  g: Game,
  id: number,
  cmd: Partial<PlayerInput['cmd']> & Pick<PlayerInput['cmd'], 'yaw' | 'pitch'>,
  fire: boolean,
) => {
  const pl = g.players.get(id)
  if (!pl) throw new Error('x')
  pl.input = { ...pl.input, fire, firePresses: fire ? 1 : 0, cmd: { ...pl.input.cmd, ...cmd } }
}

/** Give the attacker a fresh weapon, place both, wait out deploy, fire one aimed shot. */
function shootOnce(
  weaponId: string,
  opts: {
    ducked?: boolean
    aimZ?: number
    victimVel?: [number, number, number]
    victimYaw?: number
    scope?: boolean
  } = {},
) {
  const { g, a, b } = mk()
  a.guns[1] = undefined
  a.guns[2] = undefined
  a.guns[1] = newGun(weaponId)
  a.slot = 1
  deployGun(a.guns[1], 0)
  a.move.pos = [-2350, -416, FLOOR]
  b.move.pos = [-2300, -416, FLOOR] // 50u east, open floor
  a.health = 100000
  b.health = 100000 // AWP/sniper hits must leave the victim alive for the assertions
  b.move.vel = opts.victimVel ? [...opts.victimVel] : [0, 0, 0]
  if (opts.ducked) {
    b.move.ducked = true
    b.move.ducking = true
  }
  for (let i = 0; i < 80; i++) g.step() // b is idle so its vel decays...
  for (let w = 0; w < 200 && g.tick < (a.guns[1]?.deployUntilTick ?? 0); w++) g.step() // ...then past the deploy (the AWP's 1.45 s outlasts the 80-tick idle wait)
  // ...so re-apply the velocity (and duck state: 80 idle ticks unduck) right before the shot
  b.move.vel = opts.victimVel ? [...opts.victimVel] : [0, 0, 0]
  if (opts.ducked) {
    b.move.ducked = true
    b.move.ducking = true
  }
  // Fire single aimed shots until one lands (unscoped sniper spread can miss at 50u).
  for (let tries = 0; tries < 25; tries++) {
    if (opts.scope && tries === 0) {
      const pl = g.players.get(1)
      if (!pl) throw new Error('x')
      pl.input = { ...pl.input, scope: true } // scope edge (top-level field; consumed same tick, before tryFire)
    }
    if (opts.ducked) {
      b.move.ducked = true
      b.move.ducking = true
    }
    if (opts.victimVel) b.move.vel = [...opts.victimVel]
    const hp = b.health
    const aim = aimAt(g, 1, 2, opts.aimZ ?? 40)
    setInput(g, 1, aim, true)
    if (opts.victimYaw !== undefined) b.move.yaw = opts.victimYaw
    setInput(g, 2, { yaw: opts.victimYaw ?? 0, pitch: 0 }, false)
    g.step()
    if (b.health < hp) return { g, a, b }
    // wait out the fire cycle before the next try (AWP: 1.25 s)
    const wait = Math.ceil(6000 / weapon(weaponId).rpm) + 2
    for (let w = 0; w < wait; w++) {
      setInput(g, 1, { yaw: 0, pitch: 0 }, false)
      g.step()
    }
  }
  throw new Error(`no hit landed for ${weaponId}`)
}

describe('hit slowdown through real bullets (row 1.130)', () => {
  // Judge 12-08 CLOSED (row 1.130/1.327): ducked victim + large-flinch weapon -> the SMALL branch:
  // zero knockback (origin unchanged), velocity modifier 0.5, the standing small-flinch sequence.
  // Evidence [R] player.cpp:9374-9376 (the FL_DUCKING early-return) + :1232-1256 + :10987-10994,
  // MEASURED cv-awp-s1 (the full-cell replay above holds the origin rows). Green on first write:
  // the resolution confirms the shipped behavior; this cell pins it. (Not blind.)
  it('AWP chest on a ducked victim: small branch - no knockback, mod 0.5, small flinch plays', () => {
    const { b } = shootOnce('awp', { ducked: true })
    expect(b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9) // assigned 0.5, one tick of recovery
    expect(Math.hypot(b.move.vel[0], b.move.vel[1], b.move.vel[2])).toBeLessThan(1) // zero knockback
    expect(b.painSeq).toBe(100) // chest hit: head_flinch (seq 100) - the standing small-flinch sequence
  })
  it('AK chest on a standing victim: large branch, 170 u/s away from the attacker, mod 0.65', () => {
    const { b } = shootOnce('ak47')
    expect(b.move.velMod).toBeCloseTo(LARGE_FLINCH_VEL_MOD + 0.01, 9)
    // knockback direction victim-attacker = +x; magnitude 170 minus this tick's friction
    expect(b.move.vel[0]).toBeGreaterThan(100) // 170 x 0.66 scale, minus this tick's friction
    expect(b.move.vel[0]).toBeLessThan(120)
    expect(Math.abs(b.move.vel[1])).toBeLessThan(1)
    expect(Math.abs(b.move.vel[2])).toBeLessThan(1) // flat geometry: no z kick
  })

  it('M4 and AWP take the large branch too', () => {
    expect(shootOnce('m4a1').b.move.velMod).toBeCloseTo(LARGE_FLINCH_VEL_MOD + 0.01, 9)
    expect(shootOnce('awp').b.move.velMod).toBeCloseTo(LARGE_FLINCH_VEL_MOD + 0.01, 9)
  })

  it('Glock and USP take the small branch: mod 0.5, no knockback', () => {
    const g1 = shootOnce('glock18')
    expect(g1.b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9)
    expect(speed3d(g1.b.move.vel)).toBeLessThan(5) // no knockback (this tick's friction only)
    expect(shootOnce('usp').b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9)
  })

  it('a ducked victim takes the small branch even against the AK', () => {
    const { b } = shootOnce('ak47', { ducked: true, aimZ: 24 })
    expect(b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9)
    expect(speed3d(b.move.vel)).toBeLessThan(5)
  })

  it('a leg hit takes the small branch even against the AWP', () => {
    // Scoped, yaw 0 (back to the shooter): the z-6 centre line meets the R Calf (per-bone
    // onehanded bone 47: y [-6.05,3.33] straddles the axis; the row 1.94 centre gap is in X at
    // this yaw). Scoped because the calves are ~6u wide and unscoped AWP spread sprays the 25
    // seeded tries around them; the union envelope's wider legs let the old side-on aim land.
    const { b } = shootOnce('awp', { aimZ: 6, scope: true })
    expect(b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9)
    expect(speed3d(b.move.vel)).toBeLessThan(5)
  })

  it('speed gate: 299 u/s gets the impulse, 301 u/s gets nothing (3D length, not 2D)', () => {
    const slow = shootOnce('ak47', { victimVel: [299, 0, 0] })
    expect(slow.b.move.velMod).toBeCloseTo(LARGE_FLINCH_VEL_MOD + 0.01, 9)
    const fast = shootOnce('ak47', { victimVel: [301, 0, 0] })
    expect(fast.b.move.velMod).toBe(1) // untouched
    expect(fast.b.move.vel[0]).toBeGreaterThan(280) // untouched by the impulse (this tick's friction only)
    // falling at 301 u/s with 2D speed 0: the gate reads the FULL 3D length, so no impulse
    const falling = shootOnce('ak47', { victimVel: [0, 0, -301] })
    expect(falling.b.move.velMod).toBe(1)
  })

  it('knife slash takes the small branch (mod 0.5, no knockback)', () => {
    const { g, a, b } = mk()
    a.slot = 3
    a.move.pos = [-2350, -416, FLOOR]
    b.move.pos = [-2350 + 40, -416, FLOOR] // inside the 64u melee reach
    for (let i = 0; i < 80; i++) g.step()
    const aim = aimAt(g, 1, 2, 40)
    setInput(g, 1, aim, true)
    setInput(g, 2, { yaw: 0, pitch: 0 }, false)
    g.step()
    expect(b.health).toBeLessThan(100) // the slash landed
    expect(b.move.velMod).toBeCloseTo(SMALL_HIT_VEL_MOD + 0.01, 9)
    expect(speed3d(b.move.vel)).toBeLessThan(5)
  })
})

// Rig run tag3 (builder, 2026-12-03): shooter AK at (-2008,-352,-28) settled, tracking aim at
// victim origin+24; victim at (-2309.5,-800,-28) at the hit, running +x at 249.99 (yaw 0);
// knockback dir (-0.56,-0.83). Series: f1 (110.73,-89.34), f2 (83.72,-57.46), f3 (66.95,-37.37),
// floor ~38.8 while input held, full 249.99 restored 62f after the last hit.
describe('rig geometry pin (run tag3)', () => {
  it('reproduces the first three post-hit frames at the rig geometry', () => {
    const { g, a, b } = mk()
    a.guns[1] = undefined
    a.guns[2] = undefined
    a.guns[1] = newGun('ak47')
    a.slot = 1
    deployGun(a.guns[1], 0)
    // Same relative geometry as rig run tag3 (victim = attacker + (-301.5,-448), 540u,
    // knockback dir (-0.56,-0.83)), anchored on clear flat floor in our arena at z=-64.
    a.move.pos = [-2200, -300, FLOOR]
    b.move.pos = [-2501.5, -748, FLOOR]
    a.health = 100000
    for (let i = 0; i < 80; i++) g.step() // deploy
    b.move.vel = [249.99, 0, 0]
    // Victim runs +x. The rig tracked the aim at origin+24 and landed a large-branch hit
    // (chest); our leg box reaches higher than the reference engine's, so +24 reads legs here - aim +40
    // to land the same chest branch.
    const aim = aimAt(g, 1, 2, 40)
    setInput(g, 1, aim, true)
    setInput(g, 2, { yaw: 0, pitch: 0, forward: 1 }, false)
    const frames: [number, number][] = []
    g.step()
    frames.push([b.move.vel[0], b.move.vel[1]])
    for (let i = 0; i < 2; i++) {
      setInput(g, 1, { yaw: 0, pitch: 0 }, false)
      g.step()
      frames.push([b.move.vel[0], b.move.vel[1]])
    }
    // Rig: (110.73,-89.34), (83.72,-57.46), (66.95,-37.37); the sim lands within 0.03.
    expect(frames[0][0]).toBeCloseTo(110.73, 0)
    expect(frames[0][1]).toBeCloseTo(-89.34, 0)
    expect(frames[1][0]).toBeCloseTo(83.72, 0)
    expect(frames[1][1]).toBeCloseTo(-57.46, 0)
    expect(frames[2][0]).toBeCloseTo(66.95, 0)
    expect(frames[2][1]).toBeCloseTo(-37.37, 0)
    // Rig: ~38.8 floor while input held (f10), vy -> 0, full 249.99 restored 62f after the hit.
    for (let f = 4; f <= 63; f++) {
      setInput(g, 1, { yaw: 0, pitch: 0 }, false)
      g.step()
      if (f === 10) {
        expect(b.move.vel[0]).toBeCloseTo(38.78, 0)
        expect(b.move.vel[1]).toBeCloseTo(-1.99, 0)
      }
    }
    expect(b.move.vel[0]).toBeGreaterThan(248)
    expect(Math.abs(b.move.vel[1])).toBeLessThan(0.5)
  })
})
