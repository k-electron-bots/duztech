import { describe, expect, it } from 'vitest'
import { newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Semi-auto counter port for the other pistols (usp, p228, deagle, elites, fiveseven): the same
 * `++m_iShotsFired > 1` early return the glock carries (judge 12-08 ruling 1, ported in #54c7fba).
 * The gate is the FIRST statement of every Fire body - wpn_usp.cpp:164, wpn_p228.cpp:105,
 * wpn_deagle.cpp:106, wpn_elite.cpp:108, wpn_fiveseven.cpp:105 - before the accuracy update and
 * before the empty-clip return, and a no-buttons frame zeroes the counter for pistols
 * (weapons.cpp ItemPostFrame). The counter, not the press edge, is the semi-auto gate.
 *
 * Rig coverage: weapons-pair-usp (taps; a press at +14 with the gate closed keeps shots 0 and
 * loses the shot, +15 fires) and weapons-deagle-hold (a 700-frame hold fires exactly once; the
 * counter holds at 1 while the refire gate is closed, then bumps every held frame from shot+23,
 * clip frozen). p228, elites and fiveseven carry the identical source shape with no capture:
 * [R]-only, same class as the glock's tap-pair.
 */

const input = (tick: number, trigger: boolean, edge: boolean, rng: Rng) => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger,
  triggerEdge: edge,
  rng,
})

const press = (g: ReturnType<typeof newGun>, tick: number, edge: boolean, rng: Rng) =>
  tryFire(g, input(tick, true, edge, rng))
const release = (g: ReturnType<typeof newGun>, tick: number, rng: Rng) =>
  tryFire(g, input(tick, false, false, rng))

describe('semi counter port: usp (MEASURED, weapons-pair-usp)', () => {
  it('mirror: a tap reads counter 1 on the fire frame, 0 after the release frame', () => {
    const g = newGun('usp')
    const rng = new Rng(1)
    expect(press(g, 100, true, rng)).not.toBeNull()
    expect(g.ammo).toBe(11)
    expect(g.shotsFired).toBe(1)
    release(g, 100, rng)
    expect(g.shotsFired).toBe(0)
  })

  it('a press at +14 with the gate closed calls nothing: no shot and the counter is NOT bumped (rig row 314: btn=1, shots=0, clip 11)', () => {
    const g = newGun('usp')
    const rng = new Rng(1)
    expect(press(g, 100, true, rng)).not.toBeNull()
    release(g, 100, rng)
    expect(press(g, 114, true, rng)).toBeNull()
    expect(g.shotsFired).toBe(0)
    expect(g.ammo).toBe(11)
    release(g, 114, rng)
  })

  it('a tap at +15 fires (usp gate 15 ticks: rig rows 400 -> 415, 0.1549 s at ~10.3 ms frames)', () => {
    const g = newGun('usp')
    const rng = new Rng(1)
    expect(press(g, 100, true, rng)).not.toBeNull()
    release(g, 100, rng)
    for (let t = 101; t <= 115; t++) tickGun(g, t) // drain the 0.149999991 countdown like the game loop
    expect(press(g, 115, true, rng)).not.toBeNull()
    expect(g.ammo).toBe(10)
    expect(g.shotsFired).toBe(1)
  })

  it('a hold through the gate fires on the first open tick with no new edge (the s0-l1 class; usp gate 15 MEASURED)', () => {
    const g = newGun('usp')
    const rng = new Rng(1)
    expect(press(g, 100, true, rng)).not.toBeNull()
    release(g, 100, rng)
    // press one tick early, gate still closed: nothing, no bump
    for (let t = 101; t <= 114; t++) tickGun(g, t)
    expect(press(g, 114, true, rng)).toBeNull()
    expect(g.shotsFired).toBe(0)
    // keep holding with no new edge: the counter model fires at the gate tick
    tickGun(g, 115)
    expect(press(g, 115, false, rng)).not.toBeNull()
    expect(g.ammo).toBe(10)
    // and only once: the gate from this shot closes again, so the next held frame returns
    // without bumping (deagle-hold rows 301-322: the counter holds at 1 while the gate is closed)
    tickGun(g, 116)
    expect(press(g, 116, false, rng)).toBeNull()
    expect(g.shotsFired).toBe(1)
    expect(g.ammo).toBe(10)
    // the bump resumes on the first held frame after the new gate opens (115 + 15)
    for (let t = 117; t <= 130; t++) tickGun(g, t)
    expect(press(g, 130, false, rng)).toBeNull()
    expect(g.shotsFired).toBe(2)
    expect(g.ammo).toBe(10)
  })
})

describe('semi counter port: deagle (MEASURED, weapons-deagle-hold)', () => {
  it('a hold fires exactly once; the counter holds at 1 while the gate is closed, then bumps every held frame from shot+23', () => {
    const g = newGun('deagle')
    const rng = new Rng(1)
    // rig row 300: the press fires, clip 7 -> 6, shots 1
    expect(press(g, 200, true, rng)).not.toBeNull()
    expect(g.ammo).toBe(6)
    expect(g.shotsFired).toBe(1)
    // rig rows 301-322: gate closed, the counter holds at 1, clip frozen
    for (let t = 201; t <= 222; t++) {
      tickGun(g, t)
      expect(press(g, t, false, rng)).toBeNull()
      expect(g.shotsFired).toBe(1)
    }
    // rig rows 323+: gate open at shot+23 (oracle 12-04 nextattack), every held frame bumps and returns
    tickGun(g, 223)
    expect(press(g, 223, false, rng)).toBeNull()
    expect(g.shotsFired).toBe(2)
    tickGun(g, 224)
    expect(press(g, 224, false, rng)).toBeNull()
    expect(g.shotsFired).toBe(3)
    expect(g.ammo).toBe(6) // clip 6 from row 300 through row 999: one shot per hold
    release(g, 225, rng)
    expect(g.shotsFired).toBe(0)
  })
})

describe('semi counter port: p228, elites, fiveseven ([R]-only, identical source shape)', () => {
  it.each([
    ['p228', 13],
    ['elites', 30],
    ['fiveseven', 20],
  ] as const)('%s: a hold through the gate fires with no new edge, exactly once', (id, mag) => {
    const g = newGun(id)
    const rng = new Rng(1)
    expect(press(g, 100, true, rng)).not.toBeNull()
    expect(g.ammo).toBe(mag - 1)
    release(g, 100, rng)
    // press one tick after the shot and KEEP HOLDING with no new edge: under the counter model
    // the first open gate tick fires (counter 0 -> 1). No capture pins the exact gate tick for
    // these three, so assert the structural property: a shot leaves within 25 held ticks.
    let firedAt = 0
    for (let t = 101; t <= 125; t++) {
      tickGun(g, t)
      if (press(g, t, false, rng) !== null) {
        firedAt = t
        break
      }
    }
    expect(firedAt).toBeGreaterThan(101)
    expect(g.ammo).toBe(mag - 2)
    expect(g.shotsFired).toBe(1)
    // the rest of the hold fires nothing; the gate from this shot closes again, so the
    // counter holds at 1 until the new gate opens, then bumps once per held frame without firing
    tickGun(g, firedAt + 1)
    expect(press(g, firedAt + 1, false, rng)).toBeNull()
    expect(g.shotsFired).toBe(1)
    expect(g.ammo).toBe(mag - 2)
    let bumped = 0
    for (let t = firedAt + 2; t <= firedAt + 25; t++) {
      tickGun(g, t)
      expect(press(g, t, false, rng)).toBeNull()
      if (g.shotsFired > 1) {
        bumped = t
        break
      }
    }
    expect(bumped).toBeGreaterThan(firedAt + 1)
    expect(g.ammo).toBe(mag - 2)
  })
})

describe('semi counter port: ordering inside the Fire body ([R], source shape shared by all five)', () => {
  it('empty clip: the first press bumps 0 -> 1 and dry-clicks; the next held frame bumps 1 -> 2 and returns BEFORE the empty-clip path, so no second click', () => {
    const g = newGun('usp')
    const rng = new Rng(1)
    g.ammo = 0
    expect(press(g, 300, true, rng)).toBeNull()
    expect(g.dryClickTick).toBe(300)
    expect(g.shotsFired).toBe(1)
    for (let t = 301; t <= 320; t++) tickGun(g, t) // drain the dry lock's 0.2f countdown (1.357)
    expect(press(g, 320, false, rng)).toBeNull() // the 0.2 s dry lock has expired, still held
    expect(g.shotsFired).toBe(2)
    expect(g.dryClickTick).toBe(300) // unchanged: the early return ran first
  })

  it('the weapon table mirrors the counter for exactly the six semi pistols', () => {
    for (const id of ['glock18', 'usp', 'p228', 'deagle', 'elites', 'fiveseven'] as const) {
      expect(weapon(id).shotsFiredMirror, id).toBe(true)
    }
  })
})
