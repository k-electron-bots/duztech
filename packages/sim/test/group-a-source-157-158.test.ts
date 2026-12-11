import { describe, expect, it } from 'vitest'
import { chainBaseDamages } from '../src/damage'
import { deployGun, type FireInput, newGun, startReload, tickGun, tryFire } from '../src/gun'
import { Rng, buckshotSpread, bulletSpread } from '../src/rng'
import { forwardOf, norm, rightOf, upOf, type Vec3 } from '../src/vec'
import { weapon } from '../src/weapons'

/**
 * Group A verification, batch 2b: rows 1.157 (deagle, p228, fiveseven, elite) and 1.158 (M3,
 * XM1014). Label: reviewed (source-derived) pending. Source: the reference source tree, wpn_deagle.cpp:76-125,
 * wpn_p228.cpp:75-124, wpn_fiveseven.cpp:75-124, wpn_elite.cpp:76-129, wpn_m3.cpp / wpn_xm1014.cpp
 * PrimaryAttack, cbase.cpp FireBuckshots 1170-1240 and the legacy FireBullets BUCKSHOT case
 * (1117-1120), weapons.h. The pistol cones are measured from the rays actually fired.
 */
const base: FireInput = {
  tick: 0,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: true,
  triggerEdge: true,
  rng: new Rng(1),
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

interface Pistol {
  id: string
  damage: number
  rangeMod: number
  speed: number
  init: number
  min: number
  max: number
  c: number
  r: number
  air: number
  move: number
  duck: number
  stand: number
}
const PISTOLS: Pistol[] = [
  {
    id: 'deagle',
    damage: 54,
    rangeMod: 0.81,
    speed: 250,
    init: 0.9,
    min: 0.55,
    max: 0.9,
    c: 0.4,
    r: 0.35,
    air: 1.5,
    move: 0.25,
    duck: 0.115,
    stand: 0.13,
  },
  {
    id: 'p228',
    damage: 32,
    rangeMod: 0.8,
    speed: 250,
    init: 0.9,
    min: 0.6,
    max: 0.9,
    c: 0.325,
    r: 0.3,
    air: 1.5,
    move: 0.255,
    duck: 0.075,
    stand: 0.15,
  },
  {
    id: 'fiveseven',
    damage: 20,
    rangeMod: 0.885,
    speed: 250,
    init: 0.92,
    min: 0.725,
    max: 0.92,
    c: 0.275,
    r: 0.25,
    air: 1.5,
    move: 0.255,
    duck: 0.075,
    stand: 0.15,
  },
  {
    id: 'elites',
    damage: 36,
    rangeMod: 0.75,
    speed: 250,
    init: 0.88,
    min: 0.55,
    max: 0.88,
    c: 0.325,
    r: 0.275,
    air: 1.3,
    move: 0.175,
    duck: 0.08,
    stand: 0.1,
  },
]

// Effective cone of the shot just fired: ray offset along right / the spread-draw component.
function shot(g: ReturnType<typeof newGun>, i: Partial<FireInput>) {
  const inp = { ...base, ...i, rng: new Rng(1) }
  tickGun(g, inp.tick)
  const f = forwardOf(inp.yaw + g.punchYaw, inp.pitch - g.punchPitch)
  const r = rightOf(inp.yaw + g.punchYaw)
  const rays = tryFire(g, inp)
  expect(rays).not.toBeNull()
  const ray = (rays as Vec3[])[0] as Vec3
  const len = 1 / dot(ray, f)
  const d: Vec3 = [ray[0] * len - f[0], ray[1] * len - f[1], ray[2] * len - f[2]]
  return dot(d, r)
}
const draw = (seed: number) => bulletSpread(seed)[0]
// Gaps of 0.25, 0.25, 0.26, 0.74, 1.5 s (all above every pistol cycle).
const T = [100, 125, 150, 176, 250, 400]

for (const p of PISTOLS) {
  describe(`${p.id} source-derived (row 1.157)`, () => {
    const w = weapon(p.id)
    it('damage, rangeMod, speed', () => {
      expect([w.damage, w.rangeMod, w.speed]).toEqual([p.damage, p.rangeMod, p.speed])
    })
    it('deploy and reload write the init accuracy', () => {
      const g = newGun(p.id)
      deployGun(g, 0)
      expect(g.acc).toBeCloseTo(p.init, 10)
      g.acc = 0.6
      g.ammo = 1
      startReload(g, 500)
      expect(g.acc).toBeCloseTo(p.init, 10)
    })
    const states: [string, Partial<FireInput>, number][] = [
      ['stand', {}, p.stand],
      ['duck', { ducked: true }, p.duck],
      ['move (any speed above 0)', { speed2d: 1 }, p.move],
      ['air', { onGround: false }, p.air],
    ]
    it.each(states)('%s cone = k x (1 - stored acc), acc updated after each shot', (_n, st, k) => {
      const g = newGun(p.id)
      deployGun(g, 0)
      let acc = p.init
      let last = 0
      let prev = 0
      for (const tick of T) {
        // Drain the frames the game loop would run between shots (1.357): the paired cycle
        // countdown must cross <= 0 for the fire gate; the acc update is wall-dt based, unaffected.
        for (let t = prev + 1; t < tick; t++) tickGun(g, t)
        prev = tick
        const seed = 7
        const got = shot(g, { ...st, tick, seed })
        expect(got / draw(seed)).toBeCloseTo(k * (1 - acc), 5)
        const t = tick / 100
        if (last !== 0) acc = Math.min(p.max, Math.max(p.min, acc - (p.c - (t - last)) * p.r))
        last = t
        expect(g.acc).toBeCloseTo(acc, 6)
      }
    })
  })
}

describe('1.157 pistol cycle (Fire bodies subtract from the cycle argument)', () => {
  const gap = (id: string) => {
    const g = newGun(id)
    deployGun(g, 0)
    shot(g, { tick: 100, seed: 7 })
    return g.nextFireTick - 100
  }
  // deagle 0.3 - 0.075, p228/fiveseven 0.2 - 0.05, elite 0.2 - 0.125 (stock, wpn_elite.cpp:103-105).
  // Oracle 12-04: the deagle capture presses attack only on even frames, so the observed 24-frame
  // shot gaps are a press-timing artifact; the nextattack countdown opens at shot+23 (capture row
  // 76 -> open at 99, weapons-intervals fixture 1576 -> 1599) and countdownFrames(0.225) = 23.
  it('deagle 0.225 s = 23 frames (oracle nextattack opens at +23)', () =>
    expect(gap('deagle')).toBe(23))
  // Correction 12-10 (ruling (c)): the source stores 0.2f - 0.05f = 0.15000000596 (wpn_p228.cpp:103;
  // fiveseven's 0.05 is a double literal storing the same value, wpn_fiveseven.cpp:103), and the float32
  // countdown crosses one frame past the float64 floor: 16, not 15 (fire-countdown.test.ts pins).
  it('p228 0.15000000596 s = 16 frames (float32 crossing)', () => expect(gap('p228')).toBe(16))
  it('fiveseven 0.15000000596 s = 16 frames (float32 crossing)', () =>
    expect(gap('fiveseven')).toBe(16))
  it('elite 0.075 s = 8 frames', () => expect(gap('elites')).toBe(8))
})

describe('1.158 shotguns (source-derived)', () => {
  const SG = [
    {
      id: 'm3',
      pellets: 9,
      cone: 0.0675,
      range: 3000,
      speed: 230,
      start: 0.55,
      perShell: 0.45,
      cyc: 0.875,
    },
    {
      id: 'xm1014',
      pellets: 6,
      cone: 0.0725,
      range: 3048,
      speed: 240,
      start: 0.55,
      perShell: 0.3,
      cyc: 0.25,
    },
  ]
  for (const s of SG) {
    describe(s.id, () => {
      const w = weapon(s.id)
      it('pellets, base damage 20, speed, shell reload parameters', () => {
        expect([w.pellets, w.damage, w.speed]).toEqual([s.pellets, 20, s.speed])
        expect(w.shell).toMatchObject({ start: s.start, perShell: s.perShell })
      })
      it('every pellet is f + (r x + u y) x cone with the rejection-loop draw, same cone in every stance', () => {
        for (const st of [{}, { ducked: true }, { speed2d: 250 }, { onGround: false }]) {
          const g = newGun(s.id)
          deployGun(g, 0)
          const inp = { ...base, ...st, tick: 100, rng: new Rng(1) }
          const rays = tryFire(g, inp) as Vec3[]
          const f = forwardOf(0, 0)
          const r = rightOf(0)
          const u = upOf(0, 0)
          const rng2 = new Rng(1)
          for (let k = 0; k < s.pellets; k++) {
            const [sx, sy] = buckshotSpread(rng2)
            expect(sx * sx + sy * sy).toBeLessThanOrEqual(1)
            const e = norm([
              f[0] + (r[0] * sx + u[0] * sy) * s.cone,
              f[1] + (r[1] * sx + u[1] * sy) * s.cone,
              f[2] + (r[2] * sx + u[2] * sy) * s.cone,
            ])
            for (let a = 0; a < 3; a++) expect((rays[k] as Vec3)[a]).toBeCloseTo(e[a] as number, 9)
          }
        }
      })
      it('trace range', () => {
        expect(w.fire?.range).toBe(s.range)
        expect(w.fire?.penetration).toBe(0)
      })
    })
  }
  it('M3 cycle 0.875 s = 88 frames, XM1014 0.25 s = 25 frames', () => {
    for (const [id, n] of [
      ['m3', 88],
      ['xm1014', 25],
    ] as const) {
      const g = newGun(id)
      deployGun(g, 0)
      tryFire(g, { ...base, tick: 100 })
      expect(g.nextFireTick - 100).toBeGreaterThanOrEqual(n)
      expect(g.nextFireTick - 100).toBeLessThanOrEqual(n + 1)
    }
  })
  // Pellet damage (cbase.cpp:1117-1120 legacy FireBullets, :1236-1238 FireBuckshots): int((1 - traceFraction) x 20)
  // with traceFraction = hit distance / 3000 (M3) or 3048 (XM1014): linear falloff to 0 at the range cap, NOT a
  // rangeMod^(d/500) curve. The replica uses floor(20 x 0.7^(d/500)) (row 1.158 'rangeMod 0.7').
  it.each([
    ['m3', 3000],
    ['xm1014', 3048],
  ])('%s pellet damage falls linearly: int((1 - d/range) x 20)', (id, range) => {
    const w = weapon(id)
    for (const d of [0, 300, 500, 1000, 1500, 2400, 2700, 2999]) {
      const got = chainBaseDamages(w.damage, w.rangeMod, [{ od: d, dist: d }], w.fire?.range)[0]
      expect(got).toBe(Math.floor((1 - d / range) * 20))
    }
  })
})
