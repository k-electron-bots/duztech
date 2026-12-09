import { describe, expect, it } from 'vitest'
import { type Body, traceShotMulti } from '../src/damage'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
import { AMMO, MATERIALS, type PenSpec, penetrationJump } from '../src/penetration'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Group A verification, batch 2: rows 1.118, 1.159.
 * Label: reviewed (source-derived) pending. NOT VERIFIED (reserved for rig/binary rows).
 * Every expected value below is transcribed from the reference source tree (dlls/, stock build: no fixes flag, no latest-fixes flag) or from a rig number
 * recorded in docs/fidelity-coverage.md. None comes from a replica constant. Where the replica
 * diverges, the case is pinned with it.fails and recorded in the row.
 */

// ---- 1.118 penetration power per ammo type: cbase.cpp:1289-1323 (power, distance)
const PEN: Record<string, [number, number]> = {
  '9mm': [21, 800],
  '45acp': [15, 500],
  '50ae': [30, 1000],
  '762mm': [39, 5000],
  '556mm': [35, 4000],
  '338mag': [45, 8000],
  '57mm': [30, 2000],
  '357sig': [25, 800],
  buckshot: [0, 0],
}
// Bullet type per weapon (wpn_*.cpp Fire call BULLET_PLAYER_*): ak47/scout/g3sg1 762, m4a1/galil/famas/sg552/aug/sg550/m249 556,
// awp 338mag, mp5/tmp/glock/elite 9mm, mac10/ump/usp 45acp, deagle 50ae, p228 357sig, p90/fiveseven 57mm.
const BULLET: Record<string, string> = {
  ak47: '762mm',
  scout: '762mm',
  g3sg1: '762mm',
  m4a1: '556mm',
  galil: '556mm',
  famas: '556mm',
  sg552: '556mm',
  aug: '556mm',
  sg550: '556mm',
  m249: '556mm',
  awp: '338mag',
  mp5: '9mm',
  tmp: '9mm',
  glock18: '9mm',
  elites: '9mm',
  mac10: '45acp',
  ump45: '45acp',
  usp: '45acp',
  deagle: '50ae',
  p228: '357sig',
  p90: '57mm',
  fiveseven: '57mm',
}
// cbase.cpp:1380-1410 material switch: power multiplier and damage modifier (initial modifier 0.5, power x1 for wood/default).
const MAT: Record<string, [number, number]> = {
  concrete: [0.25, 0.5],
  metal: [0.15, 0.2],
  grate: [0.5, 0.4],
  vent: [0.5, 0.45],
  tile: [0.65, 0.3],
  computer: [0.4, 0.45],
  wood: [1, 0.6],
  dirt: [1, 0.5],
}
describe('1.118 penetration power / distance (cbase.cpp FireBullets3)', () => {
  it.each(Object.entries(PEN))('ammo %s power/distance', (k, [power, distance]) => {
    expect(AMMO[k]).toEqual({ power, distance })
  })
  it.each(Object.entries(BULLET))('%s uses bullet type %s', (id, b) => {
    expect(weapon(id).fire?.bullet).toBe(b)
  })
  it.each(Object.entries(MAT))('material %s: power x%d, damage x%d', (m, [decay, dmg]) => {
    const mat = MATERIALS[m as keyof typeof MATERIALS]
    expect(mat.dmgMod).toBe(dmg)
    if (m === 'wood') return // see the pinned wood divergence below
    expect(mat.powerDecay).toBe(decay)
  })
  it('wood leaves the penetration power unscaled (decay 1.0, no case in the source switch)', () => {
    expect(MATERIALS.wood.powerDecay).toBe(1)
  })
  it('the forward jump is int(power x decay): 556mm concrete 8, 338mag concrete 11, 9mm tile 13', () => {
    expect(penetrationJump(35, 'concrete')).toBe(8)
    expect(penetrationJump(45, 'concrete')).toBe(11)
    expect(penetrationJump(21, 'tile')).toBe(13)
  })
  // Source: iPenetrationPower is ONE variable, multiplied in place at every wall (cbase.cpp:1387-1408), so
  // a second wall jumps int(int(45 x 0.25) x 0.25) = 2, not 11. Only a count-3 bullet (AWP) reaches wall 2.
  it('the power decays cumulatively across walls (AWP: wall 1 jump 11, wall 2 jump 2)', () => {
    const wallsAt = [100, 200]
    const world = {
      raycast: () => Number.POSITIVE_INFINITY,
      surface: (from: number[]) => {
        const x = from[0] as number
        const wx = wallsAt.find((w) => w > x + 1e-6)
        return wx === undefined ? null : { dist: wx - x, material: 'concrete' as const, inset: 0 }
      },
    }
    const pen: PenSpec = { count: 3, ...AMMO['338mag'] }
    const target: Body = {
      id: 9,
      pos: [400, 0, -40],
      ducked: false,
      health: 100,
      armor: 0,
      helmet: false,
      alive: true,
    }
    const r = traceShotMulti(world as never, [0, 0, 0], [1, 0, 0], [target], -1, 8192, pen)
    const path = r.hits[0]?.path
    expect(path?.walls).toHaveLength(2)
    expect(path?.walls[0]?.exitDist).toBe(111) // 100 + int(45 x 0.25)
    expect(path?.walls[1]?.exitDist).toBe(202) // 200 + int(int(45 x 0.25) x 0.25) = 200 + 2
  })
})

// ---- 1.159 fire-cycle time per weapon: GetNextAttackDelay(flCycleTime) in each wpn_*.cpp, gate CanAttack: next <= time
// Seconds actually passed after the Fire-body adjustments (deagle -0.075, usp -0.075, p228/fiveseven/glock-semi -0.05,
// elite -0.125 stock). Tick = first 100 Hz frame at or after the delay; exact-integer delays allow +1 frame of float slack.
const CYCLE_S: Record<string, number> = {
  ak47: 0.0955,
  aug: 0.0825,
  deagle: 0.225,
  elites: 0.075,
  famas: 0.0825,
  fiveseven: 0.15,
  g3sg1: 0.25,
  galil: 0.0875,
  glock18: 0.15,
  m249: 0.1,
  m3: 0.875,
  xm1014: 0.25,
  m4a1: 0.0875,
  mac10: 0.07,
  mp5: 0.075,
  p228: 0.15,
  p90: 0.066,
  scout: 1.25,
  sg550: 0.25,
  sg552: 0.0825,
  tmp: 0.07,
  ump45: 0.1,
  usp: 0.15,
}
const frames = (s: number): [number, number] => {
  const f = s * 100
  const lo = Math.ceil(f - 1e-9)
  return Math.abs(f - Math.round(f)) < 1e-9 ? [lo, lo + 1] : [lo, lo]
}
const shotSpacing = (id: string): number => {
  const g = newGun(id)
  g.ammo = 1000
  const rng = new Rng(1)
  const ticks: number[] = []
  // Tap-pair input for the glock18 (press one tick, release one tick, repeat): its semi gate is
  // the shots-fired counter (judge 12-08), which only a no-buttons frame zeroes, so a held
  // trigger fires once. Other weapons hold the trigger as before; the counter mirror exists
  // only for the glock18 (see the audit note in the ledger), so this changes nothing for them.
  const tapPair = id === 'glock18'
  let prevTrigger = false
  for (let t = 1000; t < 1000 + 600; t++) {
    tickGun(g, t)
    const trigger = !tapPair || t % 2 === 0
    const i: FireInput = {
      tick: t,
      seed: 0,
      speed2d: 0,
      onGround: true,
      ducked: false,
      yaw: 0,
      pitch: 0,
      trigger,
      triggerEdge: tapPair ? trigger && !prevTrigger : true,
      rng,
    }
    prevTrigger = trigger
    if (tryFire(g, i)) ticks.push(t)
  }
  return (ticks[2] as number) - (ticks[1] as number)
}
describe('1.159 fire cycle per weapon', () => {
  // Rig anchors recorded in the ledger: M4A1 9 frames, USP semi 15, AWP 146. Glock semi 16 per
  // the oracle tap-pair capture (#364, weapons-pair-glock: presses at +14/+15 refused, +16 fires).
  it('rig anchors: m4a1 9, usp 15, glock18 16 (oracle tap-pair), awp 146', () => {
    expect(shotSpacing('m4a1')).toBe(9)
    expect(shotSpacing('usp')).toBe(15)
    expect(shotSpacing('glock18')).toBe(16)
    expect(shotSpacing('awp')).toBe(146)
  })
  const quantizationDivergent = new Set(['famas', 'sg552'])
  // Oracle overrides (12-04 tap-pair captures, ledger 1.201): the binary's float32 countdown
  // (0.2f - 0.05f = 0.15000000596) stays positive one frame past the float64 floor, so the
  // glock semi gate opens at 16, not 15 (weapons-pair-glock; same class as 0.1 -> 11).
  const ORACLE_FRAMES: Record<string, [number, number]> = { glock18: [16, 16] }
  for (const [id, s] of Object.entries(CYCLE_S)) {
    if (id === 'awp') continue
    const [lo, hi] = ORACLE_FRAMES[id] ?? frames(s)
    const run = () => {
      const n = shotSpacing(id)
      expect(n).toBeGreaterThanOrEqual(lo)
      expect(n).toBeLessThanOrEqual(hi)
    }
    if (quantizationDivergent.has(id)) {
      // 0.0825 s is 8.25 frames: the gate is next <= time, so the second shot lands on frame 9. The replica pins 8.
      it(`${id} ${s}s = ${lo} frames (source gate next <= time)`, run)
    } else it(`${id} ${s}s = ${lo}..${hi} frames`, run)
  }
})
