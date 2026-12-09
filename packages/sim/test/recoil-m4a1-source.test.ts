import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

// Row 1.147, in-game guns, source-derived. The reference source tree, wpn_m4a1.cpp:205-227 (CM4A1::M4A1Fire
// branch order: velocity.Length2D() > 0 -> move; else not FL_ONGROUND -> air; else FL_DUCKING ->
// duck; else stand) and weapons.cpp:788-809 (stock #else KickBack):
//   shot 1 kickUp = up_base; shot n>1 kickUp = n*up_modifier + up_base; punch.x -= kickUp, clamp -up_max.
// Tuples (up_base, lat_base, up_mod, lat_mod, up_max, lat_max, dir_change), written from the source:
const M4A1: Record<string, [number, number, number, number, number, number, number]> = {
  move: [1.0, 0.45, 0.28, 0.045, 3.75, 3.0, 7],
  air: [1.2, 0.5, 0.23, 0.15, 5.5, 3.5, 6],
  duck: [0.6, 0.3, 0.2, 0.0125, 3.25, 2.0, 7],
  stand: [0.65, 0.35, 0.25, 0.015, 3.5, 2.25, 7],
}
const OPTS: Record<string, Partial<FireInput>> = {
  move: { speed2d: 240 },
  air: { onGround: false },
  duck: { ducked: true },
  stand: {},
}
const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput>) =>
  tryFire(g, {
    tick,
    seed: 0,
    speed2d: 0,
    onGround: true,
    ducked: false,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
    ...o,
  })

// Fires one shot with no tickGun in between (so no punch decay), from the given pre-punch state.
// The replica stores pitch punch positive-up (source punchangle.x is negative-up), so source
// "punch.x -= kickUp; if (punch.x < -up_max) punch.x = -up_max" is pitch = min(pre + kickUp, upMax).
// Lateral: source punch.y += lat * direction, clamped to +-lat_max (weapons.cpp:788-809).
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v))
// An rng stub: next() returns a constant, so the direction_change roll is controlled exactly.
const constRng = (v: number) => ({ next: () => v }) as unknown as Rng
const shot = (
  g: ReturnType<typeof newGun>,
  tick: number,
  o: Partial<FireInput>,
  pre?: { pitch: number; yaw: number },
) => {
  g.nextFireTick = 0
  if (pre) {
    g.punchPitch = pre.pitch
    g.punchYaw = pre.yaw
  }
  const ok = fire(g, tick, o)
  expect(ok).toBeTruthy()
}

describe('m4a1 KickBack branches (row 1.147, source)', () => {
  for (const branch of Object.keys(M4A1)) {
    const [upBase, latBase, upMod, latMod, upMax, latMax] = M4A1[branch] as number[] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    it(`${branch}: every shot of a 30-shot spray follows min(acc + kick, up_max) and the lateral clamp`, () => {
      const g = newGun('m4a1')
      let pitch = 0
      let yaw = 0
      const dir = 1 // rng 0.99 never flips (1/(dc+1) <= 0.25)
      let sawPitchClamp = false
      let sawYawClamp = false
      for (let n = 1; n <= 30; n++) {
        g.kickDir = dir
        shot(g, 1000 + n, { ...(OPTS[branch] as Partial<FireInput>), rng: constRng(0.99) })
        const kick = n === 1 ? upBase : n * upMod + upBase
        const side = n === 1 ? latBase : n * latMod + latBase
        const wantPitch = Math.min(pitch + kick, upMax)
        const wantYaw = clamp(yaw + side * dir, latMax)
        if (pitch + kick > upMax) sawPitchClamp = true
        if (Math.abs(yaw + side * dir) > latMax) sawYawClamp = true
        expect(g.punchPitch, `shot ${n} pitch`).toBeCloseTo(wantPitch, 9)
        expect(g.punchYaw, `shot ${n} yaw`).toBeCloseTo(wantYaw, 9)
        expect(g.punchPitch).toBeLessThanOrEqual(upMax + 1e-12)
        expect(Math.abs(g.punchYaw)).toBeLessThanOrEqual(latMax + 1e-12)
        pitch = g.punchPitch
        yaw = g.punchYaw
      }
      // The spray is long enough to hit both clamps, so the clamps are exercised, not assumed.
      expect(sawPitchClamp).toBe(true)
      expect(sawYawClamp).toBe(true)
      expect(pitch).toBeCloseTo(upMax, 9)
      expect(Math.abs(yaw)).toBeCloseTo(latMax, 9)
    })

    it(`${branch}: direction flips exactly when the 1/(direction_change+1) roll hits`, () => {
      const dc = (M4A1[branch] as number[])[6] as number
      const p = 1 / (dc + 1)
      const flip = newGun('m4a1')
      flip.kickDir = 1
      shot(flip, 1000, { ...(OPTS[branch] as Partial<FireInput>), rng: constRng(p - 1e-9) })
      expect(flip.kickDir).toBe(-1)
      const keep = newGun('m4a1')
      keep.kickDir = 1
      shot(keep, 1000, { ...(OPTS[branch] as Partial<FireInput>), rng: constRng(p) })
      expect(keep.kickDir).toBe(1)
      // A flipped direction sends the next shot's lateral kick the other way (from zero punch).
      const g = newGun('m4a1')
      g.kickDir = -1
      shot(
        g,
        1000,
        { ...(OPTS[branch] as Partial<FireInput>), rng: constRng(0.99) },
        { pitch: 0, yaw: 0 },
      )
      expect(g.punchYaw).toBeCloseTo(-latBase, 9)
    })
  }

  // Branch order is move (speed2d > 0), then air (not on ground), then duck, then stand
  // (wpn_m4a1.cpp:205-227). Shot-1 up_base / lateral_base differ per branch, so they identify it.
  const cases: [string, Partial<FireInput>, string][] = [
    ['move + airborne -> move', { speed2d: 240, onGround: false }, 'move'],
    ['move + ducked -> move', { speed2d: 240, ducked: true }, 'move'],
    ['move + airborne + ducked -> move', { speed2d: 240, onGround: false, ducked: true }, 'move'],
    ['airborne + ducked -> air', { onGround: false, ducked: true }, 'air'],
    ['speed 0.5 (any speed > 0) -> move', { speed2d: 0.5 }, 'move'],
    ['speed 0, ground, standing -> stand', { speed2d: 0 }, 'stand'],
  ]
  for (const [name, o, want] of cases) {
    it(`branch priority: ${name}`, () => {
      const g = newGun('m4a1')
      g.kickDir = 1
      shot(g, 1000, { ...o, rng: constRng(0.99) }, { pitch: 0, yaw: 0 })
      const [upBase, latBase] = M4A1[want] as number[] as [number, number]
      expect(g.punchPitch).toBeCloseTo(upBase, 9)
      expect(g.punchYaw).toBeCloseTo(latBase, 9)
    })
  }
})

// Stock binary (not the add-on flag): wpn_usp.cpp:245 and wpn_awp.cpp:195 do `punchangle.x -= 2.0f` per
// shot (additive, no lateral, no KickBack); wpn_glock18.cpp has no punch line at all (the KickBack(0..)
// call is add-on-flag only, a dummy). The replica stores punch positive-up.
describe('usp / awp / glock18 punch (row 1.147, source)', () => {
  for (const [id, kick] of [
    ['usp', 2.0],
    ['awp', 2.0],
    ['glock18', 0],
  ] as [string, number][]) {
    it(`${id}: ${kick} per shot, no lateral`, () => {
      const g = newGun(id)
      let shots = 0
      // The glock18 semi gate is the shots-fired counter (judge 12-08), zeroed only by a
      // no-buttons frame, so release the trigger on the tick after each shot.
      let release = false
      for (let t = 1000; shots < 3 && t < 100000; t++) {
        tickGun(g, t)
        const pre = g.punchPitch
        const rel = release
        release = false
        if (rel) {
          fire(g, t, { trigger: false, triggerEdge: false })
          continue
        }
        if (fire(g, t, {})) {
          expect(g.punchPitch - pre).toBeCloseTo(kick, 6)
          expect(g.punchYaw).toBe(0)
          shots++
          release = id === 'glock18'
        }
      }
      expect(shots).toBe(3)
    })
  }
})

// m_iDirection is per weapon INSTANCE (judge ruling, Dec 7 10:10 PM): fresh gun = direction 0 (negative first kick, MEASURED on the m4a1 cells), changed
// only by the flip draw, and kept across shots and a reload. The g3sg1 and sg550 start at 1 per the ruling (their fire functions set it; the sim's
// own recoil path for those two does not read kickDir, and I have not read wpn_g3sg1.cpp or wpn_sg550.cpp myself).
describe('KickBack direction is per weapon instance', () => {
  it('a fresh m4a1 kicks negative first; a flip persists across the following shots and a reload', () => {
    const g = newGun('m4a1')
    expect(g.kickDir).toBe(-1)
    shot(g, 1000, { rng: constRng(0) }, { pitch: 0, yaw: 0 }) // first shot kicks negative, then the draw 0 flips
    expect(g.punchYaw).toBeLessThan(0)
    expect(g.kickDir).toBe(1)
    shot(g, 1001, { rng: constRng(0.99) }, { pitch: 0, yaw: 0 })
    expect(g.punchYaw).toBeGreaterThan(0)
    g.reloadDoneTick = 0
    g.ammo = 5
    shot(g, 1002, { rng: constRng(0.99) }, { pitch: 0, yaw: 0 })
    expect(g.kickDir).toBe(1)
    expect(newGun('m4a1').kickDir).toBe(-1) // another instance is unaffected
  })
  it('g3sg1 and sg550 start at direction 1 (ruling), every other weapon at 0', () => {
    expect(newGun('g3sg1').kickDir).toBe(1)
    expect(newGun('sg550').kickDir).toBe(1)
    expect(newGun('ak47').kickDir).toBe(-1)
  })
})
