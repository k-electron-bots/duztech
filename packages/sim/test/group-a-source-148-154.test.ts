import { describe, expect, it } from 'vitest'
import { currentSpread, deployGun, newGun, startReload, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Group A verification, batch 2b: rows 1.148 (SG552), 1.149 (FAMAS), 1.150 (MAC10), 1.151 (TMP),
 * 1.152 (UMP45), 1.153 (P90), 1.154 (M249). Label: reviewed (source-derived) pending, not VERIFIED.
 * Source: the reference source tree dlls/wpn_shared/wpn_<id>.cpp (PrimaryAttack spread calls,
 * <ID>Fire accuracy line, Deploy/Reload accuracy writes) and weapons.h constants, stock build
 * (no fixes flag: the divisors are `const int`, so the ladder is integer division).
 * Where the replica differs from the source the case is pinned with it.fails and recorded in the row.
 */
interface Spec {
  id: string
  damage: number
  rangeMod: number
  speed: number
  deploy: number
  reload: number
  power: 2 | 3
  div: number
  add: number
  cap: number
  moveAbove: number | null // null = the source has no move branch (ground is one cone)
  air: (a: number) => number
  move: (a: number) => number
  stand: (a: number) => number
}
const SPECS: Spec[] = [
  {
    // wpn_sg552.cpp:93-101, :113-116, :59-61/:205; weapons.h:647-650
    id: 'sg552',
    damage: 33,
    rangeMod: 0.955,
    speed: 235,
    deploy: 0.2,
    reload: 0.2,
    power: 3,
    div: 220,
    add: 0.3,
    cap: 1.0,
    moveAbove: 140,
    air: (a) => 0.035 + 0.45 * a,
    move: (a) => 0.035 + 0.075 * a,
    stand: (a) => 0.02 * a,
  },
  {
    // wpn_famas.cpp:95-105 plus the auto-mode `flSpread += 0.01` at :118-121, :127-130, :68/:233; weapons.h:2082-2090
    id: 'famas',
    damage: 30,
    rangeMod: 0.96,
    speed: 240,
    deploy: 0.2,
    reload: 0,
    power: 3,
    div: 215,
    add: 0.3,
    cap: 1.0,
    moveAbove: 140,
    air: (a) => 0.03 + 0.3 * a + 0.01,
    move: (a) => 0.03 + 0.07 * a + 0.01,
    stand: (a) => 0.02 * a + 0.01,
  },
  {
    // wpn_mac10.cpp:69-77, :87-90, :60/:175; weapons.h:1446-1453
    id: 'mac10',
    damage: 29,
    rangeMod: 0.82,
    speed: 250,
    deploy: 0.15,
    reload: 0,
    power: 3,
    div: 200,
    add: 0.6,
    cap: 1.65,
    moveAbove: null,
    air: (a) => 0.375 * a,
    move: (a) => 0.03 * a,
    stand: (a) => 0.03 * a,
  },
  {
    // wpn_tmp.cpp:69-77, :87-90, :59/:168; weapons.h:1710-1717
    id: 'tmp',
    damage: 20,
    rangeMod: 0.85,
    speed: 250,
    deploy: 0.2,
    reload: 0.2,
    power: 3,
    div: 200,
    add: 0.55,
    cap: 1.4,
    moveAbove: null,
    air: (a) => 0.25 * a,
    move: (a) => 0.03 * a,
    stand: (a) => 0.03 * a,
  },
  {
    // wpn_ump45.cpp:73-81, :91-94, :64/:179; weapons.h:1930-1937 (n^2, integer division)
    id: 'ump45',
    damage: 30,
    rangeMod: 0.82,
    speed: 250,
    deploy: 0,
    reload: 0,
    power: 2,
    div: 210,
    add: 0.5,
    cap: 1.0,
    moveAbove: null,
    air: (a) => 0.24 * a,
    move: (a) => 0.04 * a,
    stand: (a) => 0.04 * a,
  },
  {
    // wpn_p90.cpp:73-83, :95-98, :64/:182; weapons.h:1563-1570 (n^2, integer division)
    id: 'p90',
    damage: 21,
    rangeMod: 0.885,
    speed: 245,
    deploy: 0.2,
    reload: 0.2,
    power: 2,
    div: 175,
    add: 0.45,
    cap: 1.0,
    moveAbove: 170,
    air: (a) => 0.3 * a,
    move: (a) => 0.115 * a,
    stand: (a) => 0.045 * a,
  },
  {
    // wpn_m249.cpp:72-82, :94-97, :63/:177; weapons.h:1282-1289
    id: 'm249',
    damage: 32,
    rangeMod: 0.97,
    speed: 220,
    deploy: 0.2,
    reload: 0.2,
    power: 3,
    div: 175,
    add: 0.4,
    cap: 0.9,
    moveAbove: 140,
    air: (a) => 0.045 + 0.5 * a,
    move: (a) => 0.045 + 0.095 * a,
    stand: (a) => 0.03 * a,
  },
]

const mk = (id: string) => {
  const g = newGun(id)
  deployGun(g, 0)
  return g
}
const shoot = (g: ReturnType<typeof newGun>, from: number) => {
  for (let t = from; ; t++) {
    tickGun(g, t)
    if (
      tryFire(g, {
        tick: t,
        seed: 0,
        speed2d: 0,
        onGround: true,
        ducked: false,
        yaw: 0,
        pitch: 0,
        trigger: true,
        triggerEdge: true,
        rng: new Rng(1),
      })
    )
      return t
  }
}
// FIXES: every *_ACCURACY_DIVISOR is a float (weapons.h), so the ladder is UNFLOORED - the
// retail integer-division floor no longer applies (the oracle build defines FIXES).
const ladder = (s: Spec, n: number) => Math.min(s.cap, n ** s.power / s.div + s.add)

for (const s of SPECS) {
  describe(`${s.id} source-derived accuracy and cone`, () => {
    const w = weapon(s.id)
    it('damage, range modifier and run speed match weapons.h', () => {
      expect([w.damage, w.rangeMod, w.speed]).toEqual([s.damage, s.rangeMod, s.speed])
    })
    it('deploy writes the source accuracy', () => {
      expect(mk(s.id).acc).toBeCloseTo(s.deploy, 9)
    })
    it('reload start writes the source accuracy', () => {
      const g = mk(s.id)
      let t = 0
      for (let n = 0; n < 12; n++) t = shoot(g, t + 1)
      g.ammo = 1
      // Drain the frames the game loop would run before the reload press (1.357): the paired
      // cycle countdown must cross <= 0 for the reload branch (weapons.cpp:1103 np < timebase).
      for (let k = t + 1; k <= t + 200; k++) tickGun(g, k)
      expect(startReload(g, t + 200)).toBe(true)
      expect(g.acc).toBeCloseTo(s.reload, 9)
    })
    it('post-shot accuracy follows the unfloored FIXES float ladder for 25 shots', () => {
      const g = mk(s.id)
      let t = 0
      for (let n = 1; n <= 25; n++) {
        t = shoot(g, t + 1)
        expect(g.acc).toBeCloseTo(ladder(s, n), 9)
      }
    })
    const accs = [s.deploy, 0.3, 0.55, 0.75, 1.0]
    it.each(accs)('stand / duck / move / air cones at stored acc %d', (a) => {
      const g = mk(s.id)
      g.acc = a
      const at = (speed2d: number, onGround: boolean, ducked: boolean) =>
        currentSpread(w, g, { speed2d, onGround, ducked })
      expect(at(0, true, false)).toBeCloseTo(s.stand(a), 9)
      expect(at(0, true, true)).toBeCloseTo(s.stand(a), 9)
      expect(at(250, true, false)).toBeCloseTo(
        s.moveAbove === null || 250 > s.moveAbove ? s.move(a) : s.stand(a),
        9,
      )
      expect(at(0, false, false)).toBeCloseTo(s.air(a), 9)
    })
    if (s.moveAbove !== null) {
      const m = s.moveAbove
      it(`move gate is strictly above ${m} u/s`, () => {
        const g = mk(s.id)
        g.acc = 0.65
        const at = (v: number) => currentSpread(w, g, { speed2d: v, onGround: true, ducked: false })
        expect(at(m)).toBeCloseTo(s.stand(0.65), 9)
        expect(at(m + 0.01)).toBeCloseTo(s.move(0.65), 9)
      })
    }
  })
}
