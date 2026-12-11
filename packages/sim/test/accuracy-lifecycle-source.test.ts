import { describe, expect, it } from 'vitest'
import {
  type FireInput,
  currentSpread,
  deployGun,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryFire,
} from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Row 1.122, source: reference dll wpn_glock18.cpp (Deploy :69, GLOCK18Fire :155-190, Reload :270-282),
// wpn_usp.cpp (Deploy, USPFire :156-185, Reload :262-270), wpn_m4a1.cpp (M4A1Fire :134-146, Reload
// :232-244), wpn_awp.cpp (PrimaryAttack/AWPFire: no m_flAccuracy at all).
// Lifecycle: Deploy and a successful Reload START write the weapon's base accuracy; every shot reads the
// STORED accuracy for its cone and only then updates it; nothing decays it with time (idle keeps the
// stale value, the next shot's update uses the real time since the last shot); secondary attacks
// (silencer, burst toggle) never write it.
const fi = (tick: number, o: Partial<FireInput> = {}): FireInput => ({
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
/** Deployed gun, ready to fire at tick `t0`. */
const ready = (id: string, t0 = 1000) => {
  const g = newGun(id)
  deployGun(g, 0)
  for (let t = 0; t <= t0; t++) tickGun(g, t)
  return g
}
/** Release the trigger one tick, then press at `tick` (a fresh semi press). */
const press = (g: ReturnType<typeof newGun>, tick: number) => {
  tryFire(g, fi(tick - 1, { trigger: false, triggerEdge: false }))
  return tryFire(g, fi(tick))
}
const standCone = (g: ReturnType<typeof newGun>) => currentSpread(weapon(g.weaponId), g, fi(0))

describe.each([
  { id: 'glock18', init: 0.9, kStand: 0.1, decayConst: 0.325 },
  { id: 'usp', init: 0.92, kStand: 0.1, decayConst: 0.3 },
])('$id accuracy lifecycle', ({ id, init, kStand, decayConst }) => {
  it('deploy writes the base accuracy, and the first shot cone is k x (1 - base)', () => {
    const g = newGun(id)
    g.acc = 0.61
    deployGun(g, 0)
    expect(g.acc).toBe(init)
    expect(standCone(g)).toBeCloseTo(kStand * (1 - init), 9)
  })
  it('a reload that starts rewrites the base accuracy at once (not when the clip refills)', () => {
    const g = ready(id)
    g.ammo = 3
    g.acc = 0.62
    expect(startReload(g, 1000)).toBe(true)
    expect(g.reloadDoneTick).toBeGreaterThan(1000)
    expect(g.acc).toBe(init)
  })
  it('a reload that is refused (full magazine) leaves the stored accuracy alone', () => {
    const g = ready(id)
    g.acc = 0.62
    expect(startReload(g, 1000)).toBe(false)
    expect(g.acc).toBe(0.62)
  })
  it('idle never moves the stored accuracy; the next shot fires at the stale value, then recovers', () => {
    const g = ready(id)
    let t = 1000
    for (let n = 0; n < 6; n++) {
      // Drain the 0.23 s gap the way the game loop would (1.357): the cycle countdown must
      // cross <= 0 for the fire gate. tickGun never touches the stored acc, so the pins stand.
      if (n) for (let k = t - 22; k <= t; k++) tickGun(g, k)
      expect(press(g, t)).not.toBeNull()
      t += 23 // 0.23 s apart: each update subtracts (decayConst - 0.23) x 0.275
    }
    const stale = g.acc
    expect(stale).toBeLessThan(init)
    for (let k = 0; k < 400; k++) tickGun(g, t + k)
    expect(g.acc).toBe(stale)
    const staleCone = standCone(g)
    expect(staleCone).toBeCloseTo(kStand * (1 - stale), 9)
    t += 400
    expect(press(g, t)).not.toBeNull()
    expect(g.acc).toBe(init) // (decayConst - 4 s) x rate is a large negative subtract, clamped to the base
  })
  it('each shot updates by (decayConst - dt) x 0.275 using the time since the last shot', () => {
    const g = ready(id)
    press(g, 1000) // first shot ever: lastFire was 0, no update
    expect(g.acc).toBe(init)
    for (let k = 1001; k <= 1030; k++) tickGun(g, k) // drain the cycle countdown (1.357); acc is wall-dt based, unaffected
    press(g, 1030) // dt 0.30 s
    expect(g.acc).toBeCloseTo(init - (decayConst - 0.3) * 0.275, 9)
  })
  it('the stored accuracy floors at 0.6 under rapid fire (cycle gate bypassed to isolate the clamp)', () => {
    const g = ready(id)
    g.ammo = 200
    for (let n = 0; n < 30; n++) {
      g.nextFireTick = 0
      g.primaryCd = -1 // same bypass, countdown form (1.357): -1 is the PostThink clamp floor
      press(g, 1000 + n * 10)
    }
    expect(g.acc).toBe(0.6)
  })
  it('a secondary attack (silencer or burst toggle) does not write the accuracy', () => {
    const g = ready(id)
    g.acc = 0.7
    secondaryAttack(g, 1000)
    expect(g.acc).toBe(0.7)
  })
  it('deploy does not clear the last shot time, and the base accuracy survives the next shot (the 0.75 s deploy lock outlasts the decay window)', () => {
    const g = ready(id)
    press(g, 1000)
    deployGun(g, 1010)
    expect(g.acc).toBe(init)
    for (let k = 1001; k <= 1010 + 75; k++) tickGun(g, k) // drain the cycle countdown so the post-deploy press really fires (1.357)
    press(g, 1010 + 75)
    expect(g.acc).toBe(init)
  })
})

describe('m4a1 accuracy lifecycle', () => {
  it('deploy and reload start write 0.2 and zero the shot counter; the silencer toggle does not', () => {
    const g = ready('m4a1')
    expect(g.acc).toBe(0.2)
    for (let i = 0; i < 6; i++) tryFire(g, fi(1000 + i * 9, { triggerEdge: false }))
    expect(g.acc).toBeGreaterThan(0.2)
    const acc = g.acc
    const shots = g.shots
    const t = 1000 + 6 * 9 + 100
    secondaryAttack(g, t)
    expect(g.acc).toBe(acc)
    expect(g.shots).toBe(shots)
    g.reloadDoneTick = 0
    g.nextFireTick = 0
    g.ammo = 5
    expect(startReload(g, t + 300)).toBe(true)
    expect(g.acc).toBe(0.2)
    expect(g.shots).toBe(0)
    g.acc = 0.9
    deployGun(g, t + 400)
    expect(g.acc).toBe(0.2)
  })
  it('idle keeps the stale accuracy (only the shot counter decays)', () => {
    const g = ready('m4a1')
    for (let i = 0; i < 10; i++) tryFire(g, fi(1000 + i * 9, { triggerEdge: false }))
    const acc = g.acc
    for (let k = 0; k < 500; k++) tickGun(g, 1100 + k)
    expect(g.acc).toBe(acc)
  })
})

describe('awp has no accuracy state (wpn_awp.cpp reads speed, stance and zoom only)', () => {
  const cone = (g: ReturnType<typeof newGun>) => currentSpread(weapon('awp'), g, fi(0))
  it('deploy, reload and idle leave the standing cone at 0.001 + 0.08 unscoped and acc untouched', () => {
    const g = ready('awp', 2000)
    expect(g.acc).toBe(0)
    expect(cone(g)).toBeCloseTo(0.081, 9)
    g.ammo = 2
    startReload(g, 2000)
    expect(g.acc).toBe(0)
    expect(cone(g)).toBeCloseTo(0.081, 9)
    for (let k = 0; k < 300; k++) tickGun(g, 2000 + k)
    expect(cone(g)).toBeCloseTo(0.081, 9)
  })
  it('shots do not change the cone (no decay, no counter)', () => {
    const g = ready('awp', 2000)
    const first = cone(g)
    let t = 2000
    for (let n = 0; n < 4; n++) {
      expect(press(g, t)).not.toBeNull()
      expect(cone(g)).toBe(first)
      t += 146 // 1.45 s cycle
    }
    expect(g.acc).toBe(0)
  })
})
