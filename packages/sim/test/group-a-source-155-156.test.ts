import { describe, expect, it } from 'vitest'
import {
  currentSpread,
  deployGun,
  type FireInput,
  newGun,
  startReload,
  tickGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { bulletSpread } from '../src/rng'
import { forwardOf, rightOf, type Vec3 } from '../src/vec'
import { DEFAULT_ZOOM_SPEED, weapon } from '../src/weapons'

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/**
 * Group A verification, batch 2b: rows 1.155 (scout) and 1.156 (G3SG1, SG550). Label: reviewed
 * (source-derived) pending. Source: the reference source tree, wpn_scout.cpp:96-129, wpn_g3sg1.cpp:91-133,
 * wpn_sg550.cpp:98-136, weapons.h (SCOUT_* 1615-1619, G3SG1_* 1013-1017, SG550_* 1982-1986).
 * NOTE: the SG550 initial accuracy 0.9 (Spawn/Deploy) is fixes-flag-only in the source; stock never
 * initializes it (inferred 0, not source-shown). The replica follows the FIXES build; recorded in row 1.156 as
 * accepted-as-unknown.
 * The auto-sniper cones are measured from the rays the replica really fires (effective cone =
 * |ray offset| / the spread-draw component), not from a helper.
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

describe('1.155 scout (source-derived)', () => {
  const w = weapon('scout')
  it('damage 75, rangeMod 0.98, speed 260, zoom speed 220, penetration 3 / 762mm', () => {
    expect([w.damage, w.rangeMod, w.speed, w.zoomSpeed]).toEqual([75, 0.98, 260, 220])
    expect(w.fire).toMatchObject({ range: 8192, penetration: 3, bullet: '762mm' })
  })
  it('cycle 1.25 s', () => {
    const g = newGun('scout')
    deployGun(g, 0)
    tickGun(g, 200)
    tryFire(g, { ...base, tick: 200 })
    expect(g.nextFireTick - 200).toBeGreaterThanOrEqual(125)
    expect(g.nextFireTick - 200).toBeLessThanOrEqual(126)
  })
  // wpn_scout.cpp:96-110: air 0.2, > 170 u/s 0.075, ducked 0, else 0.007; :129 unscoped (fov 90) +0.025.
  const cases: [string, number, boolean, boolean, number][] = [
    ['air', 0, false, false, 0.2],
    ['move 250', 250, true, false, 0.075],
    ['move 171', 171, true, false, 0.075],
    ['170 is stand', 170, true, false, 0.007],
    ['duck', 0, true, true, 0],
    ['stand', 0, true, false, 0.007],
  ]
  for (const scoped of [true, false]) {
    it.each(cases)(`${scoped ? 'scoped' : 'unscoped'} %s`, (_n, speed2d, onGround, ducked, k) => {
      const g = newGun('scout')
      g.scoped = scoped ? 1 : 0
      expect(currentSpread(w, g, { speed2d, onGround, ducked })).toBeCloseTo(
        k + (scoped ? 0 : 0.025),
        10,
      )
    })
  }
  it('zoom steps 90 -> 40 -> 15 -> 90 (wpn_scout.cpp:74-81)', () => {
    expect(w.scope).toEqual([40, 15])
  })
})

// Effective cone of the next shot: the ray offset divided by the spread-draw component.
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
  const [sx] = bulletSpread(inp.seed)
  return dot(d, r) / sx
}
const spray = (id: string, ticks: number[], i: Partial<FireInput> = {}, scoped = 0) => {
  const g = newGun(id)
  deployGun(g, 0)
  g.scoped = scoped
  return ticks.map((tick) => shot(g, { ...i, tick, seed: 7 }))
}
// 100 (past the deploy gate), then 0.5 s later, then 0.4 s later.
const T = [100, 150, 190]

describe('1.156 G3SG1 (source-derived)', () => {
  const w = weapon('g3sg1')
  it('damage 80, rangeMod 0.98, speed 210, zoom speed 150', () => {
    expect([w.damage, w.rangeMod, w.speed, w.zoomSpeed ?? DEFAULT_ZOOM_SPEED]).toEqual([
      80, 0.98, 210, 150,
    ])
  })
  it('deploy writes 0.2 (wpn_g3sg1.cpp:60)', () => {
    const g = newGun('g3sg1')
    deployGun(g, 0)
    expect(g.acc).toBeCloseTo(0.2, 10)
  })
  // :114-131: +0.025 unscoped, acc = min(0.98, dt x 0.3 + 0.55) (0.98 on the first shot), cone
  // (1 - acc) x (k + 0.025) with the acc recomputed BEFORE the cone is used (:168).
  it('stand unscoped: first shot acc 0.98, then dt-based', () => {
    const [a, b, c] = spray('g3sg1', T)
    expect(a).toBeCloseTo((0.055 + 0.025) * (1 - 0.98), 6)
    expect(b).toBeCloseTo((0.055 + 0.025) * (1 - (0.5 * 0.3 + 0.55)), 6)
    expect(c).toBeCloseTo((0.055 + 0.025) * (1 - (0.4 * 0.3 + 0.55)), 6)
  })
  it('stand scoped has no 0.025', () => {
    const b = spray('g3sg1', T, {}, 1)[1] as number
    expect(b).toBeCloseTo(0.055 * (1 - 0.7), 6)
  })
  it.each([
    ['air', { onGround: false }, 0.45],
    ['move', { speed2d: 1 }, 0.15],
    ['duck', { ducked: true }, 0.035],
  ])('%s unscoped second shot', (_n, i, k) => {
    const b = spray('g3sg1', T, i as Partial<FireInput>)[1] as number
    expect(b).toBeCloseTo((k + 0.025) * (1 - 0.7), 6)
  })
  it('acc caps at 0.98 after a long pause', () => {
    const g = newGun('g3sg1')
    deployGun(g, 0)
    shot(g, { tick: 100, seed: 7 })
    const b = shot(g, { tick: 2000, seed: 7 })
    expect(b).toBeCloseTo(0.08 * (1 - 0.98), 6)
  })
})

describe('1.156 SG550 (source-derived)', () => {
  const w = weapon('sg550')
  it('damage 70, rangeMod 0.98, speed 210, zoom speed 150', () => {
    expect([w.damage, w.rangeMod, w.speed, w.zoomSpeed ?? DEFAULT_ZOOM_SPEED]).toEqual([
      70, 0.98, 210, 150,
    ])
  })
  it('deploy writes 0.9 (wpn_sg550.cpp:65, the fixes flag build only; stock init unknown)', () => {
    const g = newGun('sg550')
    deployGun(g, 0)
    expect(g.acc).toBeCloseTo(0.9, 10)
  })
  // PrimaryAttack (:98-112) multiplies by the STORED m_flAccuracy BEFORE SG550Fire recomputes it
  // (:126-131): a shot's cone uses the previous shot's value; the first shot has no else-branch,
  // so acc stays 0.9 after it and the second shot still reads 0.9.
  it('stand unscoped: first shot reads 0.9', () => {
    expect(spray('sg550', [100])[0]).toBeCloseTo(0.05 * (1 - 0.9) + 0.025, 6)
  })
  // DIVERGENCE: the replica recomputes acc at the top of the shot (gun.ts fireRound), so shot 2 reads the
  // dt-based value (0.825) where the source reads the stored 0.9.
  it.fails('stand unscoped: shot 2 still uses 0.9, shot 3 uses shot 2 dt-based acc', () => {
    const [, b, c] = spray('sg550', T)
    expect(b).toBeCloseTo(0.05 * (1 - 0.9) + 0.025, 6)
    expect(c).toBeCloseTo(0.05 * (1 - (0.5 * 0.35 + 0.65)) + 0.025, 6)
  })
  // DIVERGENCE: CSG550::Reload (wpn_sg550.cpp:202-219) never writes m_flAccuracy; the replica reset to 0.9.
  it.fails('reload start leaves the stored accuracy alone', () => {
    const g = newGun('sg550')
    deployGun(g, 0)
    for (const tick of T) shot(g, { tick, seed: 7 })
    const before = g.acc
    g.ammo = 1
    startReload(g, 400)
    expect(g.acc).toBeCloseTo(before, 10)
  })
  it('first shot: air, duck and move cones (move is flat 0.15, no acc factor)', () => {
    expect(spray('sg550', [100], { onGround: false })[0]).toBeCloseTo(0.45 * 0.1 + 0.025, 6)
    expect(spray('sg550', [100], { ducked: true })[0]).toBeCloseTo(0.04 * 0.1 + 0.025, 6)
    expect(spray('sg550', [100], { speed2d: 1 })[0]).toBeCloseTo(0.15 + 0.025, 6)
  })
  it('scoped has no 0.025', () => {
    expect(spray('sg550', [100], {}, 1)[0]).toBeCloseTo(0.05 * 0.1, 6)
  })
})
