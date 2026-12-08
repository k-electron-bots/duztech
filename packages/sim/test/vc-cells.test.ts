import { describe, expect, it } from 'vitest'
import { type Body, chainBaseDamages, computeDamage, traceShotMulti } from '../src/damage'
import { loadArena } from '../src/maps/arena'
import { AMMO, type PenSpec } from '../src/penetration'
import { weapon } from '../src/weapons'

/**
 * Vertical-chain cells (judge-ACCEPTED duel fixtures, fixtures/oracle/duel/vertical-chain/,
 * vc-{m4a1,awp,usp}-{c0,c1}-r1.srv.log.txt; r2 byte-identical over the common row range):
 * a straight-down shot from open sky through a STANDING onehanded victim, chest column (c0)
 * and head column (c1), pinning the multi-hit chain against the reference server rows.
 *
 * Victim (ent=2, DUZPOSE0): seq 19 ref_aim_onehanded, blend 53/127, gaitseq 1, yaw 180,
 * org -1929.99,-987.99,-27.9688 (feet -63.9688) - the exact pose the STANDING_ONEHANDED
 * table was dumped from, and sv_clienttrace=1 (DUZSTART), so the dumped table plus the
 * VERIFIED margin rule should reproduce the reference hit distances outright.
 *
 * The chain rule under test (FireBullets3, cbase.cpp:1452/1459): a player pass multiplies the
 * int-carried damage by 0.75 (TRUNCATING) and the next segment starts at hit + 42u; falloff is
 * per-segment from the previous hit's exit. Path 2's summary text said 0.5 for this leg; the
 * source read is 0.75 (entity path, 0.5 is the BSP branch) and the fixture dmgpre rows
 * (floor(31x0.75)=23, floor(114x0.75)=85) confirm 0.75. Distances: the reference prints
 * dist = f32 frac x flDistance, so the usp rows (flDistance 4096) print 168.76180 where the
 * rifle/awp rows print 168.76178 - one ray, sub-1e-4 print quantization; tolerance 1e-3.
 * DISCLOSED (fixture README): no 42u map-geometry pen leg exists (open sky); the world-floor
 * leg below is the bullet's carried damage at the floor, not a damage event.
 *
 * DIVERGENCE CAUGHT BY THIS PIN (fixed in this PR, damage.ts): the c1 pass jump lands the next
 * segment's start INSIDE the victim's dumped bone 40 box (svct-expanded). The reference hits the
 * victim - hitgroup 6 from the containing bone, distance 20.23803 = where the outer trace stops
 * (the world floor) - chaining floor(31x0.75)=23 -> 22 (16 health from the float 16.5). The sim's
 * old traceBoneBoxes startsolid rule returned that bone at t=0 (chain 23, health 17.25-read).
 * Judge 12-08 confirmed the mechanism [R, world.cpp SV_Move :1394-1442 / SV_ClipToLinks :1256]:
 * a containment registration carries fraction 1.0 and the containing box's hitgroup, rescaled by
 * the world fraction - the hit lands at the outer trace's stop; fraction 1.0 x 1.0 is a miss
 * (row 1.327). These cells pin the FIXTURE values; do not re-pin them to any sim read.
 */

const arena = loadArena()

const spec = (id: string): PenSpec => {
  const f = weapon(id).fire as { penetration: number; bullet: string }
  return { count: f.penetration, ...(AMMO[f.bullet] as { power: number; distance: number }) }
}

// DUZPOSE0 ent=2, standing (no gait inputs -> the dumped standing table, no live hull).
const VICTIM: Body = {
  id: 2,
  pos: [-1929.99, -987.99, -63.9688],
  yaw: 180,
  ducked: false,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
}

const DOWN: [number, number, number] = [0, 0, -1]
// DUZVC src columns; maxDist is the DUZVC dist= field (the weapon's fire range).
const C0: [number, number, number] = [-1928.6779, -989.2206, 160.2245]
const C1: [number, number, number] = [-1933.9827, -982.8375, 156.7438]

const trace = (id: string, src: [number, number, number], maxDist: number) =>
  traceShotMulti(arena.world, src, DOWN, [VICTIM], 1, maxDist, spec(id))

const chainOf = (hits: { dist: number; exit?: number }[]) =>
  hits.map((h) => ({ od: h.dist, dist: h.dist, ...(h.exit !== undefined ? { exit: h.exit } : {}) }))

// DUZDMG health: computeDamage with the chained base, rangeMod 1 (the game.ts pipeline shape).
const health = (id: string, group: 'head' | 'chest' | 'legs', base: number) =>
  computeDamage(weapon(id), group, 0, { armor: 0, helmet: false }, base, 1).health

describe('c0 chest column (src -1928.6779,-989.2206,160.2245, straight down)', () => {
  it('m4a1: chest at 168.76178 (32 -> 31), then the pass carries 22 into the world floor', () => {
    const r = trace('m4a1', C0, 8192)
    expect(r.hits.length).toBe(1)
    const h = r.hits[0] as { group?: string; dist: number; exit?: number }
    expect(h.group).toBe('chest')
    expect(h.dist).toBeCloseTo(168.76178, 3)
    // FireBullets3: the next segment starts at hit + 42 (never the box exit).
    expect((h.exit as number) - h.dist).toBeCloseTo(42, 9)
    // pen 2: the bullet passes and ends in the floor. The reference prints the floor leg at
    // 13.43 (2dp) past the 42u jump; the sim arena floor at this spot is -63.96875, matching
    // the reference settle (-63.9673) within the print precision. This is also the rule-(b)
    // pin (judge 12-08): registration keys on bone-box containment, NEVER the player hull -
    // the +42 jump point sits inside the victim's hull region but outside every bone box, so
    // the reference logs the WORLD (hg=0) and the sim must show no second player hit.
    expect(r.terminal.kind).toBe('world')
    // DUZBULLET: the floor leg prints dist=13.43 (2dp) past the 42u jump.
    expect(r.terminal.dist - (h.exit as number)).toBeCloseTo(13.43, 2)
    expect(r.terminal.dist).toBeCloseTo(168.76178 + 42 + 13.43, 2)
    // Carried chain: floor(31x0.75)=23, then per-segment falloff over the floor leg -> 22.
    // Mutants: no pass cost reads 30; the superseded 0.5 summary reads floor(31x0.5)=15 -> 14.
    expect(
      chainBaseDamages(32, 0.97, [...chainOf([h]), { od: r.terminal.dist, dist: r.terminal.dist }]),
    ).toEqual([31, 22])
    expect(Math.floor(Math.floor(31 * 0.5) * 0.97 ** (13.43 / 500))).toBe(14)
    // DUZDMG dmg=31.0 hitgroup=2.
    expect(health('m4a1', 'chest', 31)).toBeCloseTo(31, 9)
  })

  it('awp: chest at 168.76178 (115 -> 114), then the pass carries 84 into the world floor', () => {
    const r = trace('awp', C0, 8192)
    expect(r.hits.length).toBe(1)
    const h = r.hits[0] as { group?: string; dist: number; exit?: number }
    expect(h.group).toBe('chest')
    expect(h.dist).toBeCloseTo(168.76178, 3)
    // The floor leg measured directly (DUZBULLET dist=13.43, 2dp): the sim's pen-3 count lets
    // the bullet PASS the floor plane (thin-surface world model, terminal 'none') where the
    // reference stops at it - damage-equivalent here (open sky, nothing below), reported as a
    // world-model note; the pinned content is the carried damage at the floor distance.
    const exit = h.exit as number
    const floorLeg = arena.world.raycast([C0[0], C0[1], C0[2] - exit], DOWN, 8192)
    expect(floorLeg).toBeCloseTo(13.43, 2)
    // floor(114x0.75)=85, then falloff over the floor leg -> 84 (fixture dmgpost=84).
    expect(
      chainBaseDamages(115, 0.99, [
        ...chainOf([h]),
        { od: exit + floorLeg, dist: exit + floorLeg },
      ]),
    ).toEqual([114, 84])
    expect(health('awp', 'chest', 114)).toBeCloseTo(114, 9)
  })

  it('usp (pen 1): chest at ~168.7618 (34 -> 31) and the bullet STOPS in the body', () => {
    const r = trace('usp', C0, 4096)
    expect(r.hits.length).toBe(1)
    const h = r.hits[0] as { group?: string; dist: number }
    expect(h.group).toBe('chest')
    expect(h.dist).toBeCloseTo(168.7618, 3)
    expect(chainBaseDamages(34, 0.79, chainOf([h]))).toEqual([31])
    // pen 1: no pass, no world-floor leg - the player hit is the terminal.
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2, group: 'chest' })
    expect(health('usp', 'chest', 31)).toBeCloseTo(31, 9)
  })
})

describe('c1 head column (src -1933.9827,-982.8375,156.7438, straight down)', () => {
  it('m4a1: head at 158.47452 (32 -> 31), left leg at +42+20.23803 (floor(31x0.75)=23 -> 22)', () => {
    const r = trace('m4a1', C1, 8192)
    expect(r.hits.length).toBe(2)
    const [h0, h1] = r.hits as { group?: string; dist: number; exit?: number }[]
    expect(h0?.group).toBe('head')
    expect(h0?.dist).toBeCloseTo(158.47452, 3)
    expect((h0?.exit as number) - (h0?.dist as number)).toBeCloseTo(42, 9)
    expect(h1?.group).toBe('legs')
    // Second DUZHITF: dist=20.23803 measured from the segment start (hit + 42).
    expect((h1?.dist as number) - (h0?.exit as number)).toBeCloseTo(20.23803, 3)
    expect(h1?.dist).toBeCloseTo(158.47452 + 42 + 20.23803, 3)
    // pen 2: the bullet stops in the leg box (no count left).
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2, group: 'legs' })
    expect(chainBaseDamages(32, 0.97, chainOf(r.hits))).toEqual([31, 22])
    // Mutant: the chain without the truncating pass reads [31, 30].
    expect(Math.floor(31 * 0.97 ** (20.23803 / 500))).toBe(30)
    // DUZDMG: dmg=124.0 hitgroup=1 (31 x 4); dmg=16.5 hitgroup=6 (22 x 0.75) is the FLOAT the
    // reference logs - the applied health truncates it (the #32 legs 23.25 -> 23 form), so the
    // health is 16 and the float survives in flinchDamage.
    expect(health('m4a1', 'head', 31)).toBeCloseTo(124, 9)
    const leg = computeDamage(weapon('m4a1'), 'legs', 0, { armor: 0, helmet: false }, 22, 1)
    expect(leg.health).toBe(16)
    expect(leg.flinchDamage).toBe(16.5)
  })

  it('awp: head at 158.47452 (115 -> 114), left leg at +42+20.23803 (floor(114x0.75)=85 -> 84)', () => {
    const r = trace('awp', C1, 8192)
    expect(r.hits.length).toBe(2)
    const [h0, h1] = r.hits as { group?: string; dist: number; exit?: number }[]
    expect(h0?.group).toBe('head')
    expect(h0?.dist).toBeCloseTo(158.47452, 3)
    expect(h1?.group).toBe('legs')
    expect((h1?.dist as number) - (h0?.exit as number)).toBeCloseTo(20.23803, 3)
    expect(chainBaseDamages(115, 0.99, chainOf(r.hits))).toEqual([114, 84])
    // DUZDMG: dmg=456.0 hitgroup=1 (114 x 4), dmg=63.0 hitgroup=6 (84 x 0.75).
    expect(health('awp', 'head', 114)).toBeCloseTo(456, 9)
    expect(health('awp', 'legs', 84)).toBeCloseTo(63, 9)
    // pen 3: a count remains after the leg pass, but the fixture records no further event -
    // the retrace starts 42u under the floor. Terminal kind is world-model dependent; not pinned.
  })

  it('usp (pen 1): head at 158.47452 (34 -> 31) and the bullet STOPS in the body', () => {
    const r = trace('usp', C1, 4096)
    expect(r.hits.length).toBe(1)
    const h = r.hits[0] as { group?: string; dist: number }
    expect(h.group).toBe('head')
    expect(h.dist).toBeCloseTo(158.47452, 3)
    expect(chainBaseDamages(34, 0.79, chainOf([h]))).toEqual([31])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2, group: 'head' })
    expect(health('usp', 'head', 31)).toBeCloseTo(124, 9)
  })
})
