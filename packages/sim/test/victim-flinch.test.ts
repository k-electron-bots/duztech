import { describe, expect, it } from 'vitest'
import { victimFlinch } from '../src/damage'
import { Game, type PlayerInput } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Issue #18, rules in docs/fidelity/damage-victim-effects.md (reference convention: punch.x negative = kicked up).
const bare = { armor: 0, helmet: false }
const never = () => {
  throw new Error('rng must not be drawn')
}

describe('victimFlinch (pure rule)', () => {
  it('chest: x = -0.1 x float damage (rig glock chest 22.99 -> -2.299), no roll', () => {
    const f = victimFlinch('chest', 22.99, bare, never)
    expect(f?.x).toBeCloseTo(-2.299, 9)
    expect(f?.z).toBeUndefined()
  })

  it('stomach: float damage 38.75 -> -3.875, clamp -4 from 40 up', () => {
    expect(victimFlinch('stomach', 38.75, bare, never)?.x).toBeCloseTo(-3.875, 9)
    expect(victimFlinch('stomach', 40, bare, never)?.x).toBe(-4)
    expect(victimFlinch('chest', 39.9, bare, never)?.x).toBeCloseTo(-3.99, 9)
    expect(victimFlinch('chest', 400, bare, never)?.x).toBe(-4)
  })

  it('head without helmet: x = -0.5 x dmg clamp -12; z = dmg x uniform(-1, 1) clamp +/-9', () => {
    expect(victimFlinch('head', 16, bare, () => 0.5)).toEqual({ x: -8, z: 8 })
    expect(victimFlinch('head', 16, bare, () => -0.25)).toEqual({ x: -8, z: -4 })
    expect(victimFlinch('head', 132, bare, () => 0.5)).toEqual({ x: -12, z: 9 })
    expect(victimFlinch('head', 132, bare, () => -0.5)).toEqual({ x: -12, z: -9 })
    expect(victimFlinch('head', 24, bare, () => 0)).toEqual({ x: -12, z: 0 })
    expect(victimFlinch('head', 23.9, bare, () => 0)?.x).toBeCloseTo(-11.95, 9)
  })

  it('head: a helmet suppresses it (and draws no random); kevlar alone does not', () => {
    expect(victimFlinch('head', 132, { armor: 100, helmet: true }, never)).toBeNull()
    expect(victimFlinch('head', 132, { armor: 0, helmet: true }, never)).toBeNull()
    expect(victimFlinch('head', 132, { armor: 100, helmet: false }, () => 0.5)).toEqual({
      x: -12,
      z: 9,
    })
  })

  it('chest/stomach: kevlar equipped suppresses it whatever the remaining value; the pool-zeroing shot does not flinch, the next does', () => {
    expect(victimFlinch('chest', 31, { armor: 100, helmet: true }, never)).toBeNull()
    expect(victimFlinch('stomach', 38.75, { armor: 0.0001, helmet: false }, never)).toBeNull()
    expect(victimFlinch('chest', 31, { armor: 0, helmet: true }, never)?.x).toBeCloseTo(-3.1, 9)
  })

  it('legs never flinch', () => {
    expect(victimFlinch('legs', 23.25, bare, never)).toBeNull()
    expect(victimFlinch('legs', 500, bare, never)).toBeNull()
  })
})

const map = loadArena()
// Re-aimed 12-06 for the LIVE pose (pose.ts; gait state after the teleport settle: gaitYaw 311.31, idle1, aim blends
// b0 58 / b1 127 at victim yaw 0, gaitYaw 131.31 / b0 186 at yaw 90). The victim's horizontal aiming arm shadows the
// torso at yaw 0, so the windows are measured by firing the same seeded setup over an aim grid (the shot's own
// deviation included), then taking the centre of the same-hitgroup window:
//   yaw 0, 50u:   chest z 47..48.5 x lateral -2..0   -> (48, -1);   stomach (live boxes, margin 1.5u) -> (30, lateral 9)
//   yaw 90, 50u:  head, live-box largest region (margin 1u)        -> (57.5, lateral 10)
//   yaw 0, 160u:  stomach z 43..45 x lateral 2..7                  -> (44, lateral 4)
// Only the aim point moved: every assertion and expected value is the original.
const setup = (zOffset: number, dist = 50, lateral = 0, victimYaw = 0) => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T') // victim, processed before the shooter so the tick's decay never touches the fresh flinch
  const b = g.addPlayer(2, 'b', 'CT') // shooter, USP: 33 chest at 50u
  for (let i = 0; i < 80; i++) g.step() // past the 0.75 s deploy delay (issue #39)
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1500 + dist, -500, -64]
  a.armor = 0
  a.helmet = false
  a.health = 1000 // a 132 head hit must not kill the victim
  a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: victimYaw } }
  g.step() // settle the victim's body yaw (spawn yaw 0 faces the shooter; head aims go side-on, see below)
  const gun = a.guns[a.slot]
  if (!gun) throw new Error('victim has no gun')
  const e = g.eyePos(b)
  const dx = a.move.pos[0] - e[0]
  const dy = a.move.pos[1] + lateral - e[1]
  const dz = a.move.pos[2] + zOffset - e[2]
  const aim: Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> = {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
  const shoot = () => {
    b.input = { ...b.input, fire: true, cmd: { ...b.input.cmd, ...aim } }
    const hits: { group: string; dmg: number }[] = []
    for (const e2 of g.step()) if (e2.t === 'hit') hits.push({ group: e2.group, dmg: e2.dmg })
    b.input = { ...b.input, fire: false }
    return hits
  }
  return { g, a, gun, shoot }
}

describe('victim flinch wired into the game (issue #18)', () => {
  it('chest hit: victim view kicks up by 0.1 x 33 = 3.3 on the hit tick; roll and yaw untouched; global decay recovers it', () => {
    const { g, gun, shoot } = setup(48, 50, -1)
    gun.punchYaw = 1.5
    gun.punchRoll = 2
    const hits = shoot()
    expect(hits).toEqual([{ group: 'chest', dmg: 33 }])
    expect(gun.punchPitch).toBeCloseTo(3.3, 9)
    // not assigned by the flinch: only this tick's shared decay (k = 1 - (10 + 2.5 x 0.5) x 0.01 / 2.5 = 0.955) touched them
    expect(gun.punchYaw).toBeCloseTo(1.5 * 0.955, 9)
    expect(gun.punchRoll).toBeCloseTo(2 * 0.955, 9)
    g.step()
    expect(gun.punchPitch).toBeLessThan(3.3)
    for (let i = 0; i < 300; i++) g.step()
    expect(gun.punchPitch).toBeCloseTo(0, 6)
  })

  it('REPLACES the existing pitch punch rather than adding to it', () => {
    const { gun, shoot } = setup(48, 50, -1)
    gun.punchPitch = 5
    shoot()
    expect(gun.punchPitch).toBeCloseTo(3.3, 9)
  })

  it('stomach 41 (33 x 1.25 = 41.25) clamps at 4', () => {
    const { gun, shoot } = setup(30, 50, 9)
    const hits = shoot()
    expect(hits[0]?.group).toBe('stomach')
    expect(gun.punchPitch).toBeCloseTo(4, 9)
  })

  // Head-height aims are re-derived 12-05 under per-bone onehanded: the arms-horizontal layout
  // (model truth, judge 12-05) shadows the head from a facing victim, so the victim stands SIDE-ON
  // (yaw 90) and the aim is the measured head centre z 63.78 (docs/hitbox-bone-armed-frame0.md,
  // seq 19 row "Bip01 Head": z 58.85..68.70).
  it('head without helmet: pitch 12 (clamped) and roll within +/-9, non-zero, seed-deterministic', () => {
    const run = () => {
      const { gun, shoot } = setup(57.5, 50, 10, 90)
      expect(shoot()[0]?.group).toBe('head')
      return [gun.punchPitch, gun.punchRoll]
    }
    const [pitch, roll] = run() as [number, number]
    expect(pitch).toBeCloseTo(12, 9)
    expect(Math.abs(roll)).toBeLessThanOrEqual(9)
    expect(roll).not.toBe(0)
    expect(run()).toEqual([pitch, roll])
  })

  it('head with helmet: no flinch', () => {
    const { a, gun, shoot } = setup(57.5, 50, 10, 90)
    a.helmet = true
    a.armor = 100
    shoot()
    expect([gun.punchPitch, gun.punchYaw, gun.punchRoll]).toEqual([0, 0, 0])
  })

  it('chest with kevlar: no flinch (health still drops by the armored amount)', () => {
    const { a, gun, shoot } = setup(48, 50, -1)
    a.armor = 100
    const hits = shoot()
    expect(hits[0]?.dmg).toBeLessThan(33)
    expect(gun.punchPitch).toBe(0)
  })

  it('legs: no flinch, and existing punch is left alone', () => {
    const { gun, shoot } = setup(14, 50, -3) // lateral -3: a leg box (re-derived 12-05: per-bone onehanded L Calf y [-6.02,3.25] at z 14 - the union's y -9.52 reach is gone; probed window lateral -2..-5)
    gun.punchPitch = 2
    const hits = shoot()
    expect(hits[0]?.group).toBe('legs')
    expect(gun.punchPitch).toBeCloseTo(1.89, 9) // 2 - (10 + 2 x 0.5) x 0.01: only the shared decay, no flinch assignment
  })

  it('flinch reads the FLOAT damage: USP stomach at 160u does 31 x 1.25 = 38.75 (38 hp), flinch -3.875 not -3.8', () => {
    const { gun, shoot } = setup(44, 160, 4) // stomach (re-aimed 12-06 on the live pose; centre of the measured stomach window z 43..45 x lateral 2..7 at d160)
    const hits = shoot()
    expect(hits).toEqual([{ group: 'stomach', dmg: 38 }])
    expect(gun.punchPitch).toBeCloseTo(3.875, 9)
  })

  it('the head-flinch roll never shifts the shooter spread/recoil stream (separate rng)', () => {
    const yawSeries = (helmet: boolean) => {
      const { g, a, shoot } = setup(57.5, 50, 10, 90)
      a.helmet = helmet
      const b = g.players.get(2)
      if (!b) throw new Error('no shooter')
      b.guns[b.slot] = newGun('m4a1')
      const out: number[] = []
      for (let i = 0; i < 12; i++) {
        shoot()
        out.push(b.guns[b.slot]?.punchYaw ?? Number.NaN)
        for (let j = 0; j < 8; j++) g.step()
      }
      return out
    }
    expect(yawSeries(false)).toEqual(yawSeries(true))
  })

  it('a flinch never changes the shooter, only the victim', () => {
    const { g, shoot } = setup(48, 50, -1)
    shoot()
    const shooterGun = g.players.get(2)?.guns[2]
    expect(shooterGun?.punchRoll).toBe(0)
  })

  it('a killing blow leaves the victim punch at 0 (alive gate)', () => {
    const { a, gun, shoot } = setup(48, 50, -1)
    a.health = 10
    gun.punchPitch = 0
    const hits = shoot()
    expect(hits[0]?.group).toBe('chest')
    expect(a.alive).toBe(false)
    expect([gun.punchPitch, gun.punchYaw, gun.punchRoll]).toEqual([0, 0, 0])
  })

  it('the pool-zeroing shot does not flinch, the next shot does', () => {
    const { g, a, gun, shoot } = setup(48, 50, -1)
    a.armor = 1
    shoot()
    expect(a.armor).toBe(0)
    expect(gun.punchPitch).toBe(0)
    for (let i = 0; i < 60; i++) g.step() // clear the USP refire delay
    shoot()
    expect(gun.punchPitch).toBeGreaterThan(2)
  })

  it('a head flinch ASSIGNS over an existing landing roll', () => {
    const clean = setup(57.5, 50, 10, 90)
    clean.shoot()
    const { gun, shoot } = setup(57.5, 50, 10, 90)
    gun.punchRoll = 8.5
    expect(shoot()[0]?.group).toBe('head')
    expect(gun.punchRoll).toBe(clean.gun.punchRoll) // same seed: identical to the roll with no prior landing roll
  })

  it('punch is the player view: a weapon switch carries it and it keeps decaying', () => {
    const { g, a, gun, shoot } = setup(48, 50, -1)
    a.guns[1] = newGun('m4a1')
    gun.punchYaw = 2
    shoot()
    const before = gun.punchPitch
    expect(before).toBeCloseTo(3.3, 9)
    a.input = { ...a.input, slot: 1 }
    g.step()
    a.input = { ...a.input, slot: 0 }
    const other = a.guns[1]
    expect(gun.punchPitch).toBe(0)
    expect(other?.punchPitch).toBeGreaterThan(0)
    expect(gun.punchYaw).toBe(0)
    expect(other?.punchYaw).toBeGreaterThan(0)
    expect(other?.punchPitch).toBeLessThan(before)
    const mid = other?.punchPitch ?? 0
    for (let i = 0; i < 300; i++) g.step()
    expect(other?.punchPitch).toBeLessThan(mid)
    // switching back does not resurrect an undecayed old-gun punch
    a.input = { ...a.input, slot: a.slot === 1 ? 2 : 1 }
    g.step()
    expect(a.guns[a.slot]?.punchPitch ?? 0).toBeCloseTo(0, 6)
  })
})
