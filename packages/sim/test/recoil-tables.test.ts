import { describe, expect, it } from 'vitest'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
import { weapon } from '../src/weapons'
import { Rng } from '../src/rng'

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
]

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
  }
})

describe('row 1.147 unverified branches stay on the legacy [R] heuristic', () => {
  it('[R] air/duck tuples are NOT ported for the new-table weapons (file order, unverified)', () => {
    for (const id of ['ak47', 'galil', 'famas', 'sg552', 'm249']) {
      expect(weapon(id).kick?.air).toBeUndefined()
      expect(weapon(id).kick?.duck).toBeUndefined()
    }
    expect(weapon('aug').kick?.move).toBeUndefined() // AUG move not in the rig-verified set
    expect(weapon('ump45').kick?.move).toBeUndefined()
  })
  it('[R] weapons with no verified table at all keep the legacy heuristic (mp5, scout)', () => {
    expect(weapon('mp5').kick).toBeUndefined()
    expect(weapon('scout').kick).toBeUndefined() // scout flat -2.0 is source-read only, NOT rig-verified
  })
})
