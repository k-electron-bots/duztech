import { describe, expect, it } from 'vitest'
import { type FireInput, kickBack, newGun, tickGun, tryFire } from '../src/gun'
import { Rng, sharedRandomFloat } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * Row 1.147 (rig 12-04, VERIFIED EXACT on the binary): per-weapon KickBack tables.
 * Tuple (upBase, latBase, upMod, latMod, upMax, latMax, directionChange): shot 1 kicks
 * (upBase, latBase); shot n > 1 kicks (upBase + n*upMod, latBase + n*latMod). The pins below
 * read the per-shot punch DELTA around each fire call (post-fire minus post-decay pre-fire),
 * which equals the kick exactly while the punch is under the cap - no decay entanglement.
 * Verified branches only: air/duck stay on the legacy [R] heuristic for every weapon
 * (file-order tuples, unverified - duck is rig-blocked, air not yet run).
 */

const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput> = {}) =>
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

/** Per-shot kick deltas (pitch) and post-shot yaw magnitude for n shots at the gun's cadence. */
function kickSeries(id: string, n: number, o: Partial<FireInput> = {}) {
  const g = newGun(id)
  const deltas: number[] = []
  const yaw: number[] = []
  let shots = 0
  for (let t = 1000; shots < n && t < 100000; t++) {
    tickGun(g, t)
    const pre = g.punchPitch
    if (fire(g, t, o)) {
      deltas.push(g.punchPitch - pre)
      yaw.push(Math.abs(g.punchYaw))
      shots++
    }
  }
  if (shots < n) throw new Error(`${id}: only ${shots}/${n} shots`)
  return { g, deltas, yaw }
}

/** [weapon, branch, fire opts, upBase, upMod, latBase, shots] - rig-verified branches (row 1.147).
 * Move sprays pin 3 deep: by shot 4 the accumulated punch reaches the move upMax and the delta
 * clamps short of the kick (the clamp itself is pinned separately below). */
const TABLES: [string, string, Partial<FireInput>, number, number, number, number][] = [
  ['ak47', 'stand', {}, 1.0, 0.175, 0.375, 4],
  ['ak47', 'move', { speed2d: 240 }, 1.5, 0.225, 0.45, 3],
  ['galil', 'stand', {}, 0.65, 0.25, 0.35, 4],
  ['galil', 'move', { speed2d: 240 }, 1.0, 0.28, 0.45, 3],
  ['famas', 'stand', {}, 0.625, 0.25, 0.375, 4],
  ['famas', 'move', { speed2d: 240 }, 1.0, 0.275, 0.45, 3],
  ['sg552', 'stand', {}, 0.625, 0.25, 0.375, 4],
  ['sg552', 'move', { speed2d: 240 }, 1.0, 0.28, 0.45, 3],
  ['aug', 'stand', {}, 0.625, 0.25, 0.375, 4],
  ['m249', 'stand', {}, 0.8, 0.3, 0.35, 4],
  ['m249', 'move', { speed2d: 240 }, 1.1, 0.3, 0.5, 3],
  ['mp5', 'stand', {}, 0.25, 0.125, 0.175, 4],
  ['mac10', 'stand', {}, 0.775, 0.2, 0.425, 4],
  ['tmp', 'stand', {}, 0.725, 0.15, 0.375, 4],
  ['p90', 'stand', {}, 0.3, 0.125, 0.225, 4],
]

// Source: m_iDirection starts at 0 and a direction-0 kick is NEGATIVE (weapons.cpp 760-763 / 804), so every spray from a fresh gun kicks negative first.
const INIT = -1

describe('row 1.147 rig-verified KickBack tables (per-shot kick deltas)', () => {
  for (const [id, branch, o, upBase, upMod, latBase, shots] of TABLES) {
    it(`${id} ${branch}: shot 1 kicks ${upBase}, shot n>1 kicks ${upBase} + n*${upMod}`, () => {
      const { deltas, yaw } = kickSeries(id, shots, o)
      for (let i = 0; i < shots; i++) {
        const n = i + 1
        expect(deltas[i]).toBeCloseTo(n === 1 ? upBase : upBase + upMod * n, 6)
      }
      expect(yaw[0]).toBeCloseTo(latBase, 6)
    })
  }

  it('ump45 stand: shot 1 kicks 0.275 up / 0.2 lateral (rig verified shot 1 only; the rest of the tuple is [R] source-read)', () => {
    const { deltas, yaw } = kickSeries('ump45', 1)
    expect(deltas[0]).toBeCloseTo(0.275, 6)
    expect(yaw[0]).toBeCloseTo(0.2, 6)
  })

  it('famas stand clamps at upMax 3.5 exactly and never above (clamp verified on aug/galil/m4 runs)', () => {
    const { g } = kickSeries('famas', 14)
    expect(g.punchPitch).toBeLessThanOrEqual(3.5 + 1e-9)
    const again = kickSeries('famas', 14)
    expect(again.g.punchPitch).toBeCloseTo(3.5, 4)
  })

  it('ak47 stand clamps at upMax 5.75 exactly and never above', () => {
    const { g } = kickSeries('ak47', 20)
    expect(g.punchPitch).toBeLessThanOrEqual(5.75 + 1e-9)
    const again = kickSeries('ak47', 20)
    expect(again.g.punchPitch).toBeCloseTo(5.75, 4)
  })
})

describe('row 1.147 flat -2.0 pistols (rig-verified 12-04, no lateral, boundaryless)', () => {
  for (const id of ['deagle', 'p228', 'fiveseven', 'elites'] as const) {
    it(`${id}: every shot kicks a flat 2.0 up, no lateral, no cap (up_max 0 is boundaryless)`, () => {
      const { deltas, yaw } = kickSeries(id, 5)
      for (const d of deltas) expect(d).toBeCloseTo(2.0, 6) // a cap would shrink later deltas to 0
      for (const y of yaw) expect(y).toBe(0)
      // Boundaryless accumulation past -2.0 under sustained fire is pinned on the shared flatKick
      // path by the USP harness (shot 1 -2.00 growing to -4.32 by shot 12); at these pistols'
      // cadences decay can outpace the kick between shots, so growth is not the discriminator here.
    })
    it(`${id}: same-tick shots accumulate to exactly 6.0 after 3 - no up_max cap`, () => {
      // No ticks pass between shots, so no decay: a clamp at 2.0 (the up_max-0-clamps-to-zero
      // misreading) would hold the pitch at 2.0.
      const { g } = spraySameTick(id, 3)
      expect(g.punchPitch).toBeGreaterThan(2.0)
      expect(g.punchPitch).toBeCloseTo(6.0, 6)
    })
  }
})

/** Spray n shots on one tick (both cycle-gate forms bypassed: nextFireTick zeroed and the float32
 * countdown floored at its -1 PostThink clamp, 1.357): no decay between shots, so
 * the punch accumulates monotonically until each axis clamps. Default rng never flips direction
 * (0.5 >= 1/(directionChange+1) for every ported tuple). */
function spraySameTick(id: string, n: number, o: Partial<FireInput> = {}) {
  const g = newGun(id)
  g.ammo = 10000
  const rng = o.rng ?? ({ next: () => 0.5 } as unknown as Rng)
  const pitch: number[] = []
  const yaw: number[] = []
  for (let s = 0; s < n; s++) {
    g.nextFireTick = 0
    g.primaryCd = -1 // the countdown is the cycle gate too (1.357); -1 is its PostThink clamp floor
    if (!fire(g, 1000, { ...o, rng })) throw new Error(`${id}: shot ${s + 1} did not fire`)
    pitch.push(g.punchPitch)
    yaw.push(g.punchYaw)
  }
  return { g, pitch, yaw }
}

describe('row 1.147 per-weapon branch order (source if/else chain, first match wins)', () => {
  it('m249 checks air BEFORE move (wpn_m249.cpp:153-167): airborne + moving falls to the [R] heuristic, not the ported move tuple', () => {
    // Air branch has no tuple ported, so the legacy heuristic fires. Shot 1 kicks 1.1 either way
    // (move upBase 1.1 vs heuristic recoil 1.0 x (1 + 1x0.1)) - shots 2 and lateral discriminate.
    const { pitch, yaw } = spraySameTick('m249', 2, { speed2d: 240, onGround: false })
    expect(pitch[1] - pitch[0]).toBeCloseTo(1.2, 6) // heuristic shot 2, NOT the move tuple's 1.1 + 0.3x2 = 1.7
    expect(Math.abs(yaw[0])).toBeCloseTo(0.3, 6) // heuristic recoil x 0.3, NOT the move tuple's latBase 0.5
    expect(Math.abs(yaw[1])).toBeCloseTo(0.6, 6)
  })

  it('m249 grounded + moving still gets the rig-verified move tuple', () => {
    const { pitch, yaw } = spraySameTick('m249', 2, { speed2d: 240, onGround: true })
    expect(pitch[0]).toBeCloseTo(1.1, 6)
    expect(pitch[1] - pitch[0]).toBeCloseTo(1.1 + 0.3 * 2, 6)
    expect(Math.abs(yaw[0])).toBeCloseTo(0.5, 6)
  })

  it('ak47 checks move BEFORE air (wpn_ak47.cpp:156-170): airborne + moving gets the ported move tuple', () => {
    const { pitch, yaw } = spraySameTick('ak47', 1, { speed2d: 240, onGround: false })
    expect(pitch[0]).toBeCloseTo(1.5, 6)
    expect(Math.abs(yaw[0])).toBeCloseTo(0.45, 6)
  })
})

describe('row 1.147 clamp table: every ported tuple saturates at exactly upMax / latMax', () => {
  // [weapon, branch, fire opts, upBase, upMod, latBase, latMod, upMax, latMax, tag]
  const CLAMPS: [
    string,
    string,
    Partial<FireInput>,
    number,
    number,
    number,
    number,
    number,
    number,
    string,
  ][] = [
    ['ak47', 'stand', {}, 1.0, 0.175, 0.375, 0.0375, 5.75, 1.75, ''],
    ['ak47', 'move', { speed2d: 240 }, 1.5, 0.225, 0.45, 0.05, 6.5, 2.5, ''],
    ['galil', 'stand', {}, 0.65, 0.25, 0.35, 0.015, 3.5, 2.25, ''],
    ['galil', 'move', { speed2d: 240 }, 1.0, 0.28, 0.45, 0.045, 3.75, 3, ''],
    ['famas', 'stand', {}, 0.625, 0.25, 0.375, 0.0125, 3.5, 2.25, ''],
    ['famas', 'move', { speed2d: 240 }, 1.0, 0.275, 0.45, 0.05, 4, 2.5, ''],
    ['sg552', 'stand', {}, 0.625, 0.25, 0.375, 0.0125, 4, 2.25, ''],
    ['sg552', 'move', { speed2d: 240 }, 1.0, 0.28, 0.45, 0.04, 4.25, 2.5, ''],
    ['aug', 'stand', {}, 0.625, 0.25, 0.375, 0.0125, 3.5, 2.25, ''],
    ['m249', 'stand', {}, 0.8, 0.3, 0.35, 0.03, 3.75, 3, ''],
    ['m249', 'move', { speed2d: 240 }, 1.1, 0.3, 0.5, 0.06, 4, 3, ''],
    ['ump45', 'stand', {}, 0.275, 0.15, 0.2, 0.0225, 2.5, 1.5, '[R] '], // shot 1 rig-verified; mod/max [R]
    ['mp5', 'stand', {}, 0.25, 0.125, 0.175, 0.02, 2.25, 1.25, ''],
    ['mac10', 'stand', {}, 0.775, 0.2, 0.425, 0.03, 3, 2.75, ''],
    ['tmp', 'stand', {}, 0.725, 0.15, 0.375, 0.025, 2.75, 2.25, ''],
    ['p90', 'stand', {}, 0.3, 0.125, 0.225, 0.02, 3.25, 1.25, ''],
  ]
  for (const [id, branch, o, upBase, upMod, latBase, latMod, upMax, latMax, tag] of CLAMPS) {
    it(`${tag}${id} ${branch}: exact 2-shot accumulation, then clamps at upMax ${upMax} / latMax ${latMax} and never beyond`, () => {
      const { pitch, yaw } = spraySameTick(id, 60, o)
      // Shots 1+2 accumulate upBase + (upBase + 2*upMod) (and lateral likewise) - under every
      // tuple's max, so these pin the mod values, not just the maxes. (A 3-shot pin would already
      // clamp on the high-upMod move tuples.)
      expect(pitch[1]).toBeCloseTo(2 * upBase + 2 * upMod, 6)
      expect(yaw[1]).toBeCloseTo(INIT * (2 * latBase + 2 * latMod), 6)
      expect(Math.max(...pitch)).toBeLessThanOrEqual(upMax + 1e-9)
      expect(pitch[59]).toBeCloseTo(upMax, 6)
      expect(Math.max(...yaw.map(Math.abs))).toBeLessThanOrEqual(latMax + 1e-9)
      expect(Math.abs(yaw[59])).toBeCloseTo(latMax, 6)
    })
  }

  it('ak47 stand: lateral flips only when RANDOM_LONG(0, directionChange=8) draws 0 (P = 1/9 per shot)', () => {
    const flipping = { next: () => 0.11 } as unknown as Rng // < 1/9 -> flip
    const holding = { next: () => 0.112 } as unknown as Rng // >= 1/9 -> hold
    const f = spraySameTick('ak47', 2, { rng: flipping })
    expect(f.yaw[0]).toBeCloseTo(INIT * 0.375, 6)
    expect(f.yaw[1]).toBeCloseTo(INIT * (0.375 - 0.45), 6) // flipped: shot 2 adds 0.45 the other way
    const h = spraySameTick('ak47', 2, { rng: holding })
    expect(h.yaw[1]).toBeCloseTo(INIT * (0.375 + 0.45), 6)
  })
})

describe('row 1.147 SMG direction-change boundaries (flip iff rng < 1/(directionChange + 1))', () => {
  const DC: [string, number][] = [
    ['mp5', 10],
    ['mac10', 9],
    ['tmp', 9],
    ['p90', 8],
  ]
  for (const [id, dc] of DC) {
    it(`${id} stand: directionChange ${dc} flips just below 1/${dc + 1} and holds just above`, () => {
      const edge = 1 / (dc + 1)
      const flip = spraySameTick(id, 2, { rng: { next: () => edge - 0.001 } as unknown as Rng })
      const hold = spraySameTick(id, 2, { rng: { next: () => edge + 0.001 } as unknown as Rng })
      expect(INIT * (flip.yaw[1] as number)).toBeLessThan(INIT * (flip.yaw[0] as number)) // direction flipped after shot 1
      expect(INIT * (hold.yaw[1] as number)).toBeGreaterThan(INIT * (hold.yaw[0] as number))
    })
  }
})

describe('sharedRandomFloat is a 32-bit float result (reference return type)', () => {
  // Contract pin only: for the ported ranges every draw (low + k/65536) is already exact in float32,
  // so removing Math.fround is an equivalent mutant (checked), not a test gap.
  it('every draw is exactly representable as float32', () => {
    for (let s = 0; s < 50; s++) {
      const v = sharedRandomFloat(s, -0.75, 0.75)
      expect(v).toBe(Math.fround(v))
      const u = sharedRandomFloat(s, 0.75, 1.75)
      expect(u).toBe(Math.fround(u))
    }
  })
})

describe('row 1.147 unverified branches stay on the legacy [R] heuristic', () => {
  it('ak47 air/duck tuples PORTED (wpn_ak47.cpp:161-169); galil/famas/sg552/m249 stay unported [R]', () => {
    // AK47 duck/air KickBack tuples, source-read from wpn_ak47.cpp:161-169 (ported 2026-12-04).
    expect(weapon('ak47').kick?.duck).toEqual({
      upBase: 0.9,
      lateralBase: 0.35,
      upMod: 0.15,
      lateralMod: 0.025,
      upMax: 5.5,
      lateralMax: 1.5,
      directionChange: 9,
    })
    expect(weapon('ak47').kick?.air).toEqual({
      upBase: 2.0,
      lateralBase: 1.0,
      upMod: 0.5,
      lateralMod: 0.35,
      upMax: 9.0,
      lateralMax: 6.0,
      directionChange: 5,
    })
    for (const id of ['galil', 'famas', 'sg552', 'm249']) {
      expect(weapon(id).kick?.air).toBeUndefined()
      expect(weapon(id).kick?.duck).toBeUndefined()
    }
    expect(weapon('aug').kick?.move).toBeUndefined() // AUG move not in the rig-verified set
    expect(weapon('ump45').kick?.move).toBeUndefined()
    // Per-weapon branch order flags (source if/else chain): M249/UMP45 check air before move.
    expect(weapon('m249').kickAirFirst).toBe(true)
    expect(weapon('ump45').kickAirFirst).toBe(true)
    expect(weapon('ak47').kickAirFirst).toBeUndefined()
  })
  it('[R] scout keeps the legacy heuristic (flat -2.0 is source-read only, NOT rig-verified)', () => {
    expect(weapon('scout').kick).toBeUndefined()
  })
  it('[R] SMG move/air/duck branches are NOT ported (rig verified stand only, 12-04 PM)', () => {
    for (const id of ['mp5', 'mac10', 'tmp', 'p90']) {
      expect(weapon(id).kick?.move).toBeUndefined()
      expect(weapon(id).kick?.air).toBeUndefined()
      expect(weapon(id).kick?.duck).toBeUndefined()
    }
    expect(weapon('mac10').kickAirFirst).toBe(true) // air/move/duck/stand (row 1.147)
  })
})

/** Fire one shot at an explicit per-shot seed with the punch pre-cleared, returning the punch. */
function seededKick(id: string, seed: number, o: Partial<FireInput> = {}) {
  const g = newGun(id)
  g.ammo = 10000
  g.nextFireTick = 0
  if (!fire(g, 1000, { ...o, seed })) throw new Error(`${id}: no shot`)
  return g
}

describe('row 1.147 shotgun flat random-range kick (rig-verified 12-04: m3 frozen pick 5, xm1014 frozen pick 3)', () => {
  // Source: punch.x -= SharedRandomLong(seed+1, lo, hi) directly (#else, boundaryless), no lateral.
  // The frozen-rig stream reproduces exactly at per-shot seed 0 via the ported seed-table LCG.
  it('m3 grounded: SharedRandomLong(seed+1, 4, 6) - frozen pick 5 at seed 0, range pinned across seeds', () => {
    const want = [5, 6, 6, 6, 5, 5]
    for (let s = 0; s < want.length; s++) {
      const g = seededKick('m3', s)
      expect(g.punchPitch).toBe(want[s])
      expect(g.punchYaw).toBe(0)
    }
  })
  it('xm1014 grounded: SharedRandomLong(seed+1, 3, 5) - frozen pick 3 at seed 0, range pinned across seeds', () => {
    const want = [3, 4, 4, 5, 5, 5]
    for (let s = 0; s < want.length; s++) {
      const g = seededKick('xm1014', s)
      expect(g.punchPitch).toBe(want[s])
      expect(g.punchYaw).toBe(0)
    }
  })
  it('[R] m3/xm1014 airborne draw the 8..11 / 7..10 ranges (source FL_ONGROUND branch; rig-blocked)', () => {
    // NOTE: the row text says "branch on duck" - the source branches on FL_ONGROUND (a ducking
    // grounded player draws the GROUNDED range). Flagged in the coverage row.
    const m3want = [10, 8, 10, 10]
    for (let s = 0; s < m3want.length; s++)
      expect(seededKick('m3', s, { onGround: false }).punchPitch).toBe(m3want[s])
    const xwant = [7, 8, 9, 7]
    for (let s = 0; s < xwant.length; s++)
      expect(seededKick('xm1014', s, { onGround: false }).punchPitch).toBe(xwant[s])
  })
  it('m3: the flat kick is boundaryless - 3 frozen shots accumulate to exactly 15', () => {
    const g = newGun('m3')
    g.ammo = 100
    for (let s = 0; s < 3; s++) {
      g.nextFireTick = 0
      fire(g, 1000, { seed: 0 })
    }
    expect(g.punchPitch).toBe(15)
  })
})

describe('row 1.147 auto-sniper kick (rig-verified 12-04: sg550 -0.750/-0.082, g3sg1 -1.563/-0.082, reproduced exactly)', () => {
  // Source (#else): punch.x -= SharedRandomFloat(seed+4, upMin, upMax) + punch.x x 0.25; in the
  // reference's negative-up coordinates the 0.25 term leaks 25% of the standing punch per shot
  // (punch = punch x 0.75 + draw here). punch.y += SharedRandomFloat(seed+5, -0.75, 0.75),
  // independent sign per shot, no direction-flip mechanism, no clamps.
  it('g3sg1: up SharedRandomFloat(seed+4, 0.75, 1.75), lateral SharedRandomFloat(seed+5, -0.75, 0.75), frozen picks at seed 0', () => {
    const ups = [1.5634, 1.418, 1.3939, 1.7238, 0.9403]
    const lats = [-0.082, -0.1061, 0.2238, -0.5597, -0.018]
    for (let s = 0; s < ups.length; s++) {
      const g = seededKick('g3sg1', s)
      expect(g.punchPitch).toBeCloseTo(ups[s], 3)
      expect(g.punchYaw).toBeCloseTo(lats[s], 3)
    }
  })
  it('sg550: up (0.75, 1.25) has an integer-truncated range of 0, so the draw is exactly 0.75 at every seed; lateral matches the rig at seed 0', () => {
    // util.cpp UTIL_SharedRandomFloat: `unsigned int range = high - low` truncates 0.5 to 0.
    for (let s = 0; s < 40; s++) expect(seededKick('sg550', s).punchPitch).toBe(0.75)
    expect(seededKick('sg550', 0).punchYaw).toBeCloseTo(-0.082, 3)
  })
  it('lateral (-0.75, 0.75) truncates its range to 1: draws stay in [-0.75, 0.25) over many seeds', () => {
    for (const id of ['sg550', 'g3sg1']) {
      for (let s = 0; s < 200; s++) {
        const y = seededKick(id, s).punchYaw
        expect(y).toBeGreaterThanOrEqual(-0.75)
        expect(y).toBeLessThan(0.25)
      }
    }
  })
  it('g3sg1 up (0.75, 1.75) has range 1: draws stay in [0.75, 1.75) over many seeds', () => {
    for (let s = 0; s < 200; s++) {
      const y = seededKick('g3sg1', s).punchPitch
      expect(y).toBeGreaterThanOrEqual(0.75)
      expect(y).toBeLessThan(1.75)
    }
  })
  it('the 0.25 compounding term: same-tick shots leak 25% (dead-but-faithful; at the 0.25s cycle decay clears the punch first, rig 12-04)', () => {
    const g = newGun('g3sg1')
    g.ammo = 100
    for (let s = 0; s < 2; s++) {
      g.nextFireTick = 0
      fire(g, 1000, { seed: 0 })
    }
    expect(g.punchPitch).toBeCloseTo(1.5634 * 1.75, 3) // 0.75 x 1.5634 + 1.5634
  })
  it('no up_max clamp and no lateral direction memory: a pre-kicked view still adds the full draw', () => {
    const g = newGun('sg550')
    g.ammo = 100
    g.punchPitch = 10 // far past any plausible max
    const pre = g.punchPitch
    g.nextFireTick = 0
    fire(g, 1000, { seed: 0 })
    expect(g.punchPitch).toBeCloseTo(pre * 0.75 + 0.75, 3)
  })
})

describe('row 1.147 ADD guards (weapons.cpp:745-768; the ADD branch is the stock binary)', () => {
  const k = {
    upBase: 1,
    lateralBase: 0.5,
    upMod: 0.1,
    lateralMod: 0.05,
    upMax: 2,
    lateralMax: 1.5,
    directionChange: 7,
  }
  it('a punch already past the bound is left, not clamped back (vertical and lateral)', () => {
    const g = newGun('m4a1')
    g.punchPitch = 5 // past upMax 2
    g.punchYaw = -3 // past lateralMax 1.5
    kickBack(g, k, 1, new Rng(1))
    expect(g.punchPitch).toBe(5)
    expect(g.punchYaw).toBe(-3)
  })
  it('an axis at max 0 is boundaryless', () => {
    const g = newGun('m4a1')
    kickBack(g, { ...k, upMax: 0, lateralMax: 0 }, 1, new Rng(1))
    expect(g.punchPitch).toBeCloseTo(1, 6) // upBase added, no cap
    expect(Math.abs(g.punchYaw)).toBeCloseTo(0.5, 6)
  })
  it('direction_change 0 consumes no RNG and never flips', () => {
    const g = newGun('m4a1')
    let calls = 0
    class NoFlip extends Rng {
      override next() {
        calls++
        return 0 // 0 < 1/(0+1): an RNG-consuming flip would always trigger
      }
    }
    kickBack(g, { ...k, directionChange: 0 }, 1, new NoFlip(1))
    expect(g.kickDir).toBe(-1)
    expect(calls).toBe(0)
  })
})
