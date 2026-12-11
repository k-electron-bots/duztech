import { describe, expect, it } from 'vitest'
import { computeDamage, hitboxes, traceShot } from '../src/damage'
import {
  autoReload,
  currentSpread,
  type FireInput,
  newGun,
  startReload,
  tickGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { WEAPONS, weapon } from '../src/weapons'
import { World } from '../src/world'

const base = (o: Partial<FireInput> = {}): FireInput => ({
  tick: 100,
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

describe('weapon table', () => {
  it('the knife is WEAPON_NOCLIP: clip and reserve read -1 like the oracle (session fixture f1089)', () => {
    const k = newGun('knife')
    expect(k.ammo).toBe(-1)
    expect(k.reserve).toBe(-1)
  })
  it('has all 24 reference game firearms plus the knife (grenades are phase 3) with verified AK numbers', () => {
    expect(WEAPONS.filter((w) => w.id !== 'knife')).toHaveLength(24)
    const ak = weapon('ak47')
    expect([ak.price, ak.damage, ak.mag, ak.rpm, ak.speed, ak.armorRatio]).toEqual([
      2500, 36, 30, 600, 221, 0.775,
    ])
    expect(weapon('awp').damage).toBe(115)
  })
})

describe('damage seam', () => {
  const none = { armor: 0, helmet: false }
  it('applies hit-group multipliers (AK 36: head 144, chest 36, stomach 45, legs 27 at point blank)', () => {
    const ak = { ...weapon('ak47'), rangeMod: 1 }
    expect(computeDamage(ak, 'head', 0, none).health).toBeCloseTo(144, 5)
    expect(computeDamage(ak, 'chest', 0, none).health).toBeCloseTo(36, 5)
    expect(computeDamage(ak, 'stomach', 0, none).health).toBeCloseTo(45, 5)
    expect(computeDamage(ak, 'legs', 0, none).health).toBeCloseTo(27, 5)
  })
  it('range falloff: floor(0.98^(1000/500) of base) at 1000 units (reference floors before hit-group mult)', () => {
    expect(computeDamage(weapon('ak47'), 'chest', 1000, none).health).toBeCloseTo(
      Math.floor(36 * 0.98 * 0.98),
      4,
    )
  })
  it('armor worked example: 36 dmg, armor 100, ratio 0.775 -> int(27.9) = 27 health, 4.05 armor lost (float)', () => {
    const r = computeDamage({ ...weapon('ak47'), rangeMod: 1 }, 'chest', 0, {
      armor: 100,
      helmet: false,
    })
    expect(r.health).toBe(27) // truncated (issue #30)
    expect(r.armorLoss).toBeCloseTo(4.05, 4)
  })
  it('headshot ignores armor without helmet, uses it with helmet', () => {
    const ak = { ...weapon('ak47'), rangeMod: 1 }
    expect(computeDamage(ak, 'head', 0, { armor: 100, helmet: false }).health).toBeCloseTo(144, 5)
    expect(computeDamage(ak, 'head', 0, { armor: 100, helmet: true }).health).toBe(
      Math.trunc(144 * 0.775),
    )
  })
  it('depleted armor passes the rest of the damage to health', () => {
    const r = computeDamage({ ...weapon('ak47'), rangeMod: 1 }, 'chest', 0, {
      armor: 2,
      helmet: false,
    })
    expect(r.armorLoss).toBe(2)
    expect(r.health).toBeCloseTo(36 - 4, 5)
  })
})

describe('hit tracing', () => {
  const world = new World([[500, -100, 0, 520, 100, 200]]) // wall at x=500
  const body = {
    id: 2,
    pos: [300, 0, 0] as [number, number, number],
    ducked: false,
    health: 100,
    armor: 0,
    helmet: false,
    alive: true,
  }
  it('hits the head box at eye height and the legs low', () => {
    // re-aimed 12-07 (SIM-DERIVED, no rig cell covers this construction): the dump-derived standing table
    // (hitbox-bones-standing) puts the head at (3.8, -5.0, 53.5) and the aiming arm guards it front-on (a +x
    // ray at head height lands arms for z 50.5..56 - faithful arm-guard under the verified margin rule). The
    // head window is side-on: a +y ray at x 3.8 lands head for z 53.5..56; aim mid-band.
    const head = traceShot(world, [303.8, -200, 54.5], [0, 1, 0], [body], 1)
    expect(head).toMatchObject({ kind: 'player', target: 2, group: 'head' })
    // Legs still land down the centreline: the dumped pose's feet span z ~2.7..9.2 at y -5.5 (calves 15..23).
    const legs = traceShot(world, [0, -5.5, 10], [1, 0, 0], [body], 1)
    expect(legs.group).toBe('legs')
  })
  it('a wall in front blocks the shot, and the shooter is never hit', () => {
    const behind = { ...body, id: 3, pos: [600, 0, 0] as [number, number, number] }
    expect(traceShot(world, [0, 0, 64], [1, 0, 0], [behind], 1).kind).toBe('world')
    const self = { ...body, id: 1, pos: [0, 0, 0] as [number, number, number] }
    expect(traceShot(world, [0, 0, 64], [1, 0, 0], [self], 1).target).not.toBe(1)
  })
  it('ducked hitboxes are half height', () => {
    const top = Math.max(...hitboxes({ pos: [0, 0, 0], ducked: true }).map((h) => h.box[5]))
    expect(top).toBeCloseTo(34.24, 5) // calibrated head top 68.48 x 36/72
  })
})

describe('gun seam', () => {
  it('fire rate: AK at 600 RPM waits 10 ticks at 100 Hz between shots', () => {
    const g = newGun('ak47')
    expect(tryFire(g, base({ tick: 100 }))).not.toBeNull()
    for (let t = 101; t < 110; t++) expect(tryFire(g, base({ tick: t }))).toBeNull()
    expect(tryFire(g, base({ tick: 110 }))).not.toBeNull()
  })
  it('semi-auto pistol needs a fresh trigger press', () => {
    const g = newGun('deagle')
    expect(tryFire(g, base({ tick: 100 }))).not.toBeNull()
    for (let t = 101; t <= 200; t++) tickGun(g, t) // drain the 0.225f cycle countdown (1.357)
    expect(tryFire(g, base({ tick: 200, triggerEdge: false }))).toBeNull()
    expect(tryFire(g, base({ tick: 200, triggerEdge: true }))).not.toBeNull()
  })
  it('moving accuracy is about 10x worse than standing, air worse again; walking counts as standing', () => {
    const g = newGun('ak47')
    const w = weapon('ak47')
    const stand = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    const walk = currentSpread(w, g, { speed2d: 139, onGround: true, ducked: false })
    const run = currentSpread(w, g, { speed2d: 221, onGround: true, ducked: false })
    const air = currentSpread(w, g, { speed2d: 221, onGround: false, ducked: false })
    expect(walk).toBe(stand)
    expect(run / stand).toBeGreaterThan(9)
    expect(run / stand).toBeLessThan(11)
    expect(air).toBeGreaterThan(run)
  })
  it('AWP crouched and scoped has zero spread; standing unscoped adds 0.08', () => {
    const g = newGun('awp')
    const w = weapon('awp')
    g.scoped = 1
    expect(currentSpread(w, g, { speed2d: 0, onGround: true, ducked: true })).toBe(0)
    g.scoped = 0
    expect(currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(0.081, 6)
  })
  it('spread grows with consecutive shots; a long idle decays the counter to 0 and resets accuracy (#91, FIXES)', () => {
    const g = newGun('ak47')
    const w = weapon('ak47')
    const s0 = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    let t = 100
    for (let k = 0; k < 8; k++) {
      tryFire(g, base({ tick: t }))
      t += 10
    }
    const s8 = currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })
    expect(s8 / s0).toBeGreaterThan(3)
    // FIXES (weapons.cpp:1120-1156): the counter decays only while the button is NOT held, so the
    // pause needs an explicit release edge. Release clamps the counter to 15 and arms the 0.4 s
    // hold; steps then re-anchor from the current frame and land every third 0.01 s tick, so 15
    // steps need ~0.85 s - the 1.2 s idle drains the counter to 0 and the stored accuracy resets
    // to GetBaseAccuracy (0.2). Retail kept the stale capped value (M4A1 rig 2026-12-03); FIXES
    // supersedes.
    tryFire(g, base({ tick: t, trigger: false, triggerEdge: false }))
    for (let k = 1; k <= 120; k++) tickGun(g, t + k)
    expect(currentSpread(w, g, { speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(s0, 6)
    // The next shot fires at the reset 0.2, then the float ladder stores n = 1 -> 0.355.
    tryFire(g, base({ tick: t + 200 }))
    expect(g.acc).toBe(0.355)
  })
  it('recoil kicks the view up and recovers', () => {
    const g = newGun('ak47')
    tryFire(g, base())
    expect(g.punchPitch).toBeGreaterThan(0.5)
    for (let k = 0; k < 120; k++) tickGun(g, 200 + k)
    expect(g.punchPitch).toBeLessThan(0.01)
  })
  it('same seed gives the same rays (determinism)', () => {
    const a = tryFire(newGun('ak47'), base({ rng: new Rng(7), speed2d: 200 }))
    const b = tryFire(newGun('ak47'), base({ rng: new Rng(7), speed2d: 200 }))
    expect(a).toEqual(b)
  })
  it('shotguns fire all pellets; reload refills from reserve; dry fire clicks and locks, auto-reload after release (#42)', () => {
    expect(tryFire(newGun('m3'), base())).toHaveLength(9)
    const g = newGun('ak47')
    g.ammo = 0
    expect(tryFire(g, base({ tick: 10 }))).toBeNull()
    expect(g.reloadDoneTick).toBe(0)
    // The dry lock is the float32 countdown now (row 1.357): 0.2f written at the click, no integer
    // write. The +20 anchor is the measured oracle dry-to-dry cadence (1.357, 20 rows at 10 ms),
    // pinned bit-exact in dry-fire.test.ts.
    expect(g.primaryCd).toBe(Math.fround(0.2))
    for (let t = 11; t <= 30; t++) tickGun(g, t) // 20 frames: the 0.2f chain crosses <= 0 at set + 20
    expect(autoReload(g, 30, false)).toBe(true)
    expect(g.reloadDoneTick).toBe(30 + 246) // float32 countdown: 2.45 s is 246 frames (oracle session f828->f1074)
    tickGun(g, g.reloadDoneTick)
    expect([g.ammo, g.reserve]).toEqual([30, 60])
    const h = newGun('ak47')
    expect(startReload(h, 0)).toBe(false) // full mag
  })
})

describe('view punch decay (reference PM_DropPunchAngle, weapon-agnostic)', () => {
  it('len -= (10 + 0.5*len) per second, every 10 ms tick, floored at 0', () => {
    for (const id of ['ak47', 'usp', 'awp']) {
      const g = newGun(id)
      g.punchPitch = 6
      tickGun(g, 1)
      expect(g.punchPitch).toBeCloseTo(5.87, 5) // 6 - (10 + 3) * 0.01
      tickGun(g, 2)
      expect(g.punchPitch).toBeCloseTo(5.74065, 5) // 5.87 - (10 + 2.935) * 0.01
      for (let t = 3; t <= 10; t++) tickGun(g, t)
      expect(g.punchPitch).toBeCloseTo(4.72886, 4)
      for (let t = 11; t <= 100; t++) tickGun(g, t)
      expect(g.punchPitch).toBe(0)
    }
  })
})
