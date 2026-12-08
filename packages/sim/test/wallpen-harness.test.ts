import { describe, expect, it } from 'vitest'
import {
  type Body,
  chainBaseDamages,
  computeDamage,
  traceShot,
  traceShotMulti,
} from '../src/damage'
import { loadArena, surfaceTexture } from '../src/maps/arena'
import {
  AMMO,
  MATERIALS,
  materialOfTexture,
  type PenSpec,
  penetrationChain,
  penetrationJump,
} from '../src/penetration'
import { weapon } from '../src/weapons'
import { type RayWorld, World } from '../src/world'

/**
 * Wall penetration parity with the stock reference server (slice 2f, issue #5; harness runs 20261203:
 * 2f-wood-pos, 2f-wood-usp-neg, 2f-wood-glock-neg, 2f-statue-neg, 2f-trench-neg). Expected values are
 * quoted from issue #5 comment 7376842580 and the table from comment 7376938972, never recomputed
 * from the sim. Observed at the damage seams (traceShot, computeDamage) on the real arena BSP.
 *
 * Recorded: M4A1 through the 8u game_fj2dk ledge wall (x -2464..-2456, y 48..416, z 224..320),
 * shooter and target on the z=224 ledge at y=200, 15.9u in, 8u wall, 16u out: 3 of 4 taps landed
 * D 13.99 hg 2 = 14 applied. Chain 32 > 31 > 15 > 14 with dmgMod 0.5.
 *
 * RE-DERIVED 12-05 (per-bone onehanded victims, docs/hitbox-bone-armed-frame0.md seq 19): the
 * arms-horizontal layout is model truth (judge 12-05, invariant across aim poses), so a facing OR
 * back-facing level chest-height shot lands on an extended arm - and the sandbag rig's own
 * binary-logged 5/6 ARM hits (issue #68) confirm exactly that. The binary-logged hg 2 (chest)
 * outcomes here reconstruct SIDE-ON: victim facing reconstructed side-on (session records lost);
 * consistent across 8 pins; reopens if the armed-pose geometry probe revises onehanded frame-0.
 * RE-DERIVED 12-06 (live-pose lane revised the baked onehanded frame-0 table): the side-on near face along the z-53 ray is now 5.310743 (was 6.23686; probed with traceShot, body yaw 90, z 53 still chest), every position below moves by that same -0.926117 (6.23686 - 5.310743189). All distances, chains, gates and expected values are unchanged.
 * Side-on near face along the z-53 ray = 5.310743 (Spine3 entry plane, computed from the seq 19
 * matrices). Superseded: the union-era "targets FACE the shooter" fit (yaw 180), which compensated
 * the union envelope's provisional right-arm rear reach.
 */
const none = { armor: 0, helmet: false }
const arena = loadArena()
const spec = (id: string): PenSpec => {
  const f = weapon(id).fire as { penetration: number; bullet: string }
  return { count: f.penetration, ...(AMMO[f.bullet] as { power: number; distance: number }) }
}
const body = (x: number, y: number, z: number, yaw = 0): Body => ({
  id: 2,
  pos: [x, y, z],
  ducked: false,
  yaw,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
})
// Eye height 53 above the z=224 ledge: the calibrated chest envelope spans 47..57.76 above the feet.
const EYE_Z = 224 + 53
// Re-aimed 12-06: the revised baked onehanded head box (yaw 0, no gait) spans z 55.5..57.5; the old head-height ray z 64 now
// passes over it, so every z-64 head shot moves to its centre. Same hitgroup (head); positions, distances and expectations unchanged.
const HEAD_Z = 56.5
const shooterX = -2464 - 15.9 // 15.9u west of the wall entry face
// Re-derived 12-07 (the victim's x is the scene's one free parameter; the rig log gives hg 2, D 13.99 and the
// 15.9/16 segments, not the victim position): placed so the VERIFIED-rule crosspoint (dump-derived standing
// table + margin, DIST_EPSILON short of the expanded face) lands 16.0u past the exit face. The 12-06 constant
// 5.310743 put the hand-fitted table's raw Spine3 face there; the faithful geometry moves it +0.4439.
const targetX = -2456 + 16 + 5.7546661 // side-on chest crosspoint 16u past the exit face
const shot = (id: string) =>
  traceShot(
    arena.world,
    [shooterX, 200, EYE_Z],
    [1, 0, 0],
    [body(targetX, 200, 224, 90)], // side-on: the binary-logged hg 2 (chest) reconstructs side-on (session records lost; see the header)
    1,
    8192,
    spec(id),
  )

describe('through the 8u ledge wall (M4A1, recorded positive)', () => {
  const m4 = weapon('m4a1')
  it('the shot reaches the chest and reports one wall of dmgMod 0.5 with the recorded 15.9u / 16u segments', () => {
    const h = shot('m4a1')
    expect(h).toMatchObject({ kind: 'player', target: 2, group: 'chest' })
    expect(h.path?.walls).toHaveLength(1)
    expect(h.path?.walls[0]?.dmgMod).toBe(0.5)
    expect(h.path?.walls[0]?.dist).toBeCloseTo(15.9, 1)
    expect(h.path?.finalDist).toBeCloseTo(16, 1)
  })
  it('chain is 31, 15, 14 from 32 (recorded: int(32x0.97^(15.9/500))=31, int(31x0.5)=15, int(15x0.97^(16/500))=14)', () => {
    const h = shot('m4a1')
    expect(penetrationChain(32, 0.97, h.path as NonNullable<typeof h.path>)).toEqual([31, 15, 14])
  })
  it('applied damage is 14 on the chest (recorded D 13.99 hg 2 = 14 applied)', () => {
    const h = shot('m4a1')
    const r = computeDamage(m4, 'chest', 53.9, none, m4.damage, m4.rangeMod, h.path)
    expect(r.health).toBe(14)
  })
  it('one dmgMod product at the end would NOT match: 32 x 0.5 = 16, not 14', () => {
    const h = shot('m4a1')
    expect(computeDamage(m4, 'chest', 0, none, 32, 0.97, h.path).health).not.toBe(16)
  })
  it('the AK-47 also passes the wall (source: pen 2, 762mm; #122): chain 35 > 17 > 16, applied 16', () => {
    // Bullet-type discriminator: the AK shoots 762mm (power 39 -> jump int(39x0.25) = 9), NOT
    // 556mm (35 -> 8) - the chain values below cannot tell the two ammos apart on this geometry.
    expect(weapon('ak47').fire?.bullet).toBe('762mm')
    expect(penetrationJump(AMMO[weapon('ak47').fire?.bullet as '762mm'].power, 'concrete')).toBe(9)
    expect(penetrationJump(AMMO['556mm'].power, 'concrete')).toBe(8) // mutant guard
    const h = shot('ak47')
    expect(h).toMatchObject({ kind: 'player', target: 2, group: 'chest' })
    const ak = weapon('ak47')
    expect(penetrationChain(ak.damage, ak.rangeMod, h.path as NonNullable<typeof h.path>)).toEqual([
      35, 17, 16,
    ])
    expect(computeDamage(ak, 'chest', 0, none, ak.damage, ak.rangeMod, h.path).health).toBe(16)
  })
  it('the AWP (pen 3) also passes the wall; both arena walls read dmgMod 0.5', () => {
    expect(shot('awp').kind).toBe('player')
  })
})

describe('pen-1 negatives (USP and glock, same wall and spots: 0 damage events in 4 taps each)', () => {
  for (const id of ['usp', 'glock18']) {
    it(`${id} stops at the wall`, () => {
      const h = shot(id)
      expect(h.kind).toBe('world')
      expect(h.target).toBeUndefined()
      expect(h.path).toBeUndefined()
    })
  }
  it('pen counts are the recorded data: AWP 3, M4A1 2, USP 1, glock 1', () => {
    expect([3, 2, 1, 1]).toEqual(
      ['awp', 'm4a1', 'usp', 'glock18'].map((id) => weapon(id).fire?.penetration),
    )
  })
})

describe('thick walls (budget by jump)', () => {
  it('statue A solid 96u block, M4: 128u in, 156u through: chain 31 > 15 > 14, applied 14', () => {
    // Rig-verified (#71 correction, 20261203 PM; statue96-m4): statue A is a SOLID 96u concrete
    // block; the M4 flies through it: 3/3 hits, 14 applied. Chain int(32x0.97^(128/500))=31,
    // int(31x0.5)=15, int(15x0.97^(156/500))=14. One surface hit (the entry) for the whole block:
    // the post-jump retrace ignores the containing solid (no second hit, dmgMod or pen cost).
    // Entry jump ~8u: 5.56mm power x concrete decay 0.25 = int(8.75) = 8 (entry -2272.03, retrace start -2264.0).
    expect(penetrationJump(AMMO['556mm']?.power as number, 'concrete')).toBe(8)
    const h = traceShot(
      arena.world,
      [-2272 - 128, -496, -11],
      [1, 0, 0],
      [body(-2264 + 156 + 5.310743, -496, -64, 90)], // side-on: hg 2 chest is binary-logged (rig D-rows); near face 156u past the retrace start (reconstructed side-on, session records lost; consistent across 8 pins; reopens if the armed-pose geometry probe revises onehanded frame-0)
      1,
      8192,
      spec('m4a1'),
    )
    expect(h).toMatchObject({ kind: 'player', group: 'chest' })
    const path = h.path as NonNullable<typeof h.path>
    expect(penetrationChain(32, 0.97, path)).toEqual([31, 15, 14])
    expect(computeDamage(weapon('m4a1'), 'chest', 0, none, 32, 0.97, path).health).toBe(14)
  })
  it('statue A solid 96u block, AWP scoped (rig: 2/2 hits, 56 applied): chain 114 > 57 > 56', () => {
    // Rig-verified (#71 correction, statue96-awp): int(115x0.99^(128/500))=114, int(114x0.5)=57,
    // int(57x0.99^(156/500))=56. Same geometry as the M4 through-shot.
    const h = traceShot(
      arena.world,
      [-2272 - 128, -496, -11],
      [1, 0, 0],
      [body(-2264 + 156 + 5.310743, -496, -64, 90)], // side-on, same geometry as the M4 through-shot; hg NOT logged for this run (rig logs only "2/2 hits, 56 applied")
      1,
      8192,
      spec('awp'),
    )
    // hg provenance (judge 12-05 (d)): damage-inferred (rig logged no hitgroup) and damage-equal
    // (chest/arms both x1), so this pin asserts the damage; group noted as comment only: the sim
    // lands chest under the side-on reconstruction.
    expect(h.kind).toBe('player')
    const path = h.path as NonNullable<typeof h.path>
    expect(penetrationChain(115, 0.99, path)).toEqual([114, 57, 56])
    expect(computeDamage(weapon('awp'), 'chest', 0, none, 115, 0.99, path).health).toBe(56)
  })
  it('a 64u concrete block still passes the M4A1 in ONE wall-charge (#71: the retrace ignores the containing solid)', () => {
    // No interior re-hit, no second dmgMod, one pen spent, however thick the block. Post-jump at
    // 108, free flight to the chest near face at 286: finalDist 178. Chain int(32x0.97^(100/500))=31,
    // int(31x0.5)=15, int(15x0.97^(178/500))=14. Target side-on (re-derived 12-05: per-bone onehanded
    // side face 5.310743 = Spine3 entry plane along the z-53 ray - docs/hitbox-bone-armed-frame0.md seq 19).
    const w = new World([[100, -50, 0, 164, 50, 200]])
    const h = traceShot(
      w,
      [0, 0, 53],
      [1, 0, 0],
      [body(291.310743, 0, 0, 90)],
      1,
      8192,
      spec('m4a1'),
    )
    expect(h).toMatchObject({ kind: 'player', group: 'chest' })
    const path = h.path as NonNullable<typeof h.path>
    expect(path.walls.length).toBe(1)
    expect(penetrationChain(32, 0.97, path)).toEqual([31, 15, 14])
  })
  it('an AWP (pen 3) also passes the 64u block with ONE dmgMod, never the old interior chain', () => {
    // Chain int(115x0.99^(100/500))=114, int(114x0.5)=57, int(57x0.99^(178/500))=56.
    const w = new World([[100, -50, 0, 164, 50, 200]])
    const h = traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], [body(300, 0, 0)], 1, 8192, spec('awp'))
    expect(h.kind).toBe('player')
    const path = h.path as NonNullable<typeof h.path>
    expect(path.walls.length).toBe(1)
    expect(penetrationChain(115, 0.99, path)).toEqual([114, 57, 56])
  })
  it('two SEPARATE 16u solids with an air gap are two real hits: AWP passes both, chain 114 > 57 > 56 > 28 > 27', () => {
    // #71: max-thickness questions only arise for two separate solids. Wall2 entry is 39u past the
    // post-jump point (at 111): 5u marched out of slab1 + 34u of air. After wall2 the jump lands
    // inside solid again and the flight continues.
    // int(57x0.99^(39/500))=56, int(56x0.5)=28, int(28x0.99^(125/500))=27.
    const w = new World([
      [100, -50, 0, 116, 50, 200],
      [150, -50, 0, 166, 50, 200],
    ])
    const h = traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], [body(300, 0, 0)], 1, 8192, spec('awp'))
    expect(h.kind).toBe('player')
    const path = h.path as NonNullable<typeof h.path>
    expect(path.walls.length).toBe(2)
    // Wall distances keep measuring from the post-jump segment start: skip + flight.
    expect(path.walls[1].dist).toBeCloseTo(39, 6)
    expect(penetrationChain(115, 0.99, path)).toEqual([114, 57, 56, 28, 27])
  })
  it('two separate 16u solids stop the M4A1 (pen 2) at the SECOND wall, at its true position', () => {
    const w = new World([
      [100, -50, 0, 116, 50, 200],
      [150, -50, 0, 166, 50, 200],
    ])
    const h = traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], [body(300, 0, 0)], 1, 8192, spec('m4a1'))
    expect(h.kind).toBe('world')
    expect(h.dist).toBeCloseTo(150, 5)
  })
  it('the march-out costs no gate distance, but the segment reach halves per wall (1.169 per-segment model)', () => {
    // AWP pen 3, reach 8192. The entry wall at 100 halves the reach to (8192 - 100) x 0.5 = 4046 from
    // the post-jump point. The 3789u skip through the block plus the 4150u flight to the far slab is
    // beyond that reach, so the bullet stops before the slab and never reaches the body. A second wall
    // 100u past the block exit is within the reach and passes.
    const far = new World([
      [100, -50, 0, 3900, 50, 200],
      [8050, -50, 0, 8066, 50, 200],
    ])
    const stop = traceShot(far, [0, 0, 53], [1, 0, 0], [body(8150, 0, 0)], 1, 8192, spec('awp'))
    expect(stop.kind).not.toBe('player')
    const near = new World([
      [100, -50, 0, 3900, 50, 200],
      [4000, -50, 0, 4016, 50, 200],
    ])
    const h = traceShot(near, [0, 0, 53], [1, 0, 0], [body(4040, 0, 0)], 1, 8192, spec('awp'))
    expect(h.kind).toBe('player')
    expect((h.path as NonNullable<typeof h.path>).walls.length).toBe(2)
  })
  it('a segment that never leaves the solid within range hits nothing', () => {
    // Post-jump at 108 inside a 9000u block: the exit (8892u away) is past the remaining 8084u.
    const w = new World([[100, -50, 0, 9000, 50, 200]])
    const h = traceShot(w, [0, 0, 53], [1, 0, 0], [body(9500, 0, 0)], 1, 8192, spec('m4a1'))
    expect(h.kind).toBe('none')
  })
  it('march-out precision: a body 1u past the exit face is still hit (the epsilon skips no one)', () => {
    const w = new World([[100, -50, 0, 164, 50, 200]])
    const h = traceShot(
      w,
      [0, 0, 53],
      [1, 0, 0],
      [body(170.7546661, 0, 0, 90)],
      1,
      8192,
      spec('m4a1'),
    )
    expect(h.kind).toBe('player')
    expect(h.dist).toBeCloseTo(165, 5) // expanded-hull crosspoint at 170.7546661-5.7546661 (re-derived 12-07, see the 8u ledge cell), 1u past the exit face
  })
  it('a 7.9u slab (box worlds have no trace inset, so 8u would sit exactly on the jump) is passed by an M4A1 but not by a pen-1 gun', () => {
    const w = new World([[100, -50, 0, 107.9, 50, 200]])
    const t = [body(140, 0, 0)]
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, spec('m4a1')).kind).toBe('player')
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, spec('usp')).kind).toBe('world')
  })
  it('two stacked 8u slabs: AWP (pen 3) passes both, M4A1 (pen 2) stops at the second', () => {
    const w = new World([
      [100, -50, 0, 107.9, 50, 200],
      [150, -50, 0, 157.9, 50, 200],
    ])
    const t = [body(200, 0, 0)]
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, spec('awp')).kind).toBe('player')
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, spec('m4a1')).kind).toBe('world')
  })
})

describe('1.169 segment reach: factors and the jump (boundary pins on synthetic worlds)', () => {
  const awp = spec('awp')
  const reaches = (w2: number, max: number) =>
    traceShot(
      new World([
        [100, -50, 0, 107.9, 50, 200],
        [w2, -50, 0, w2 + 8, 50, 200],
      ]),
      [0, 0, 53],
      [1, 0, 0],
      [body(w2 + 19.310743, 0, 0, 90)], // side-on; the near face stays at w2+14 (re-derived 12-05: per-bone onehanded side face 5.310743 = Spine3 entry plane along the z-53 centre-column ray, computed from the seq 19 matrices - docs/hitbox-bone-armed-frame0.md; side-on so the 42u pass jump clears the ~15u-deep body)
      1,
      max,
      awp,
    ).kind === 'player'
  it('after a wall the reach is (reach - segment) x 0.5 measured from the post-jump point; the jump is not subtracted', () => {
    // Range 2000, entry wall 100u out: reach 950 from the post-jump point (111.03). A second wall whose
    // face is 926u further on (x 1037) leaves reach 12 for the body behind it. Boundary measured at
    // x 1037.0; 4u either side. Subtracting the jump moves it to about 1026, a 0.6 factor to about 1500.
    expect(reaches(1033, 2000)).toBe(true)
    expect(reaches(1041, 2000)).toBe(false)
  })
  it('the same boundary scales with the range (8192: 4133)', () => {
    expect(reaches(4129, 8192)).toBe(true)
    expect(reaches(4137, 8192)).toBe(false)
  })
  it('after a player pass the reach is (reach - segment) x 0.75 and the 42u jump is not subtracted', () => {
    // Range 2000, a player hit 136u out leaves (2000 - 136) x 0.75 = 1398 from the pass point (hit + 42).
    // A wall whose face sits at x 1568 is the measured edge for a body right behind it; 4u either side.
    // A factor of 0.5 or 1.0, or subtracting the jump, each move this edge by 30u or more.
    const behind = (w: number) =>
      traceShotMulti(
        new World([[w, -50, 0, w + 8, 50, 200]]),
        [0, 0, 53],
        [1, 0, 0],
        [body(141.310743, 0, 0, 90), { ...body(w + 19.310743, 0, 0, 90), id: 3 }], // side-on: player 1's hit stays at 136, the wall body's near face at w+14 (re-derived 12-05: per-bone side face 5.310743 = Spine3 entry plane, seq 19)
        1,
        2000,
        awp,
      ).hits.some((h) => h.target === 3)
    expect(behind(1564)).toBe(true)
    expect(behind(1572)).toBe(false)
  })
})

describe('1.169 player-pass gate: a segment longer than the gate (strictly) ends the bullet AFTER its hit lands', () => {
  // The first player's chest crosspoint sits 5.7546661u short of its origin x (re-derived 12-07: the
  // VERIFIED margin rule + dump-derived standing table replace the hand-fitted table's raw face, +0.4439
  // from the 12-06 slab constant; side-on so the 42u pass jump clears the body). x = D + 5.7546 (rounded
  // down 0.0000661) puts the hit a hair under D: the crosspoint is no clean decimal, so the exactly-at-gate
  // case carries a sub-0.0001 residue and the dist assertions read closeTo(3); the boundary pins are the
  // 100u under/over cases.
  const shoot = (id: string, d1: number, w?: World) => {
    const range = (weapon(id).fire as { range: number }).range
    const hits = traceShotMulti(
      w ?? new World([]),
      [0, 0, 53],
      [1, 0, 0],
      [body(d1 + 5.7546, 0, 0, 90), { ...body(d1 + 105.7546, 0, 0, 90), id: 3 }],
      1,
      range,
      spec(id),
    ).hits
    return hits
  }
  for (const [id, gate] of [
    ['deagle', 1000],
    ['m4a1', 4000],
  ] as const) {
    it(`${id} (gate ${gate}): 100u under goes through, exactly ${gate} goes through, 100u over stops after player 1`, () => {
      expect(shoot(id, gate - 100).map((h) => h.target)).toEqual([2, 3])
      const exact = shoot(id, gate)
      expect(exact[0]?.dist).toBeCloseTo(gate, 3)
      expect(exact.map((h) => h.target)).toEqual([2, 3])
      const over = shoot(id, gate + 100)
      expect(over.map((h) => h.target)).toEqual([2])
      expect(over[0]?.dist).toBeCloseTo(gate + 100, 3)
    })
  }
  it('wall then players: the gate counts the segment since the wall, not the whole line (oracle-derived damage)', () => {
    // AWP with a 1000u gate and pen 3. Wall at x 100 (7.9 thick). Segment lengths are measured from the
    // post-jump point, so a first player 1100u beyond the wall end stops the bullet and one 900u
    // beyond lets it reach the second.
    const awp = { ...spec('awp'), distance: 1000 }
    const w = weapon('awp')
    const run = (x1: number) =>
      traceShotMulti(
        new World([[100, -50, 0, 107.9, 50, 200]]),
        [0, 0, 53],
        [1, 0, 0],
        [body(x1 - 8.689257, 0, 0, 90), { ...body(x1 + 91.310743, 0, 0, 90), id: 3 }], // side-on: same hit distances as the union placements (re-derived 12-05: per-bone side face 5.310743 = Spine3 entry plane, seq 19)
        1,
        8192,
        awp,
      ).hits
    // Cumulative-vs-segment probes: hit distances 1086 and 1106 are past the 1000u gate measured from the
    // origin but within it measured from the wall exit (111); 1116 is 1005u past the exit and stops.
    expect(run(1100).map((h) => h.target)).toEqual([2, 3])
    expect(run(1120).map((h) => h.target)).toEqual([2, 3])
    expect(run(1130).map((h) => h.target)).toEqual([2])
    const through = run(1000)
    expect(through.map((h) => h.target)).toEqual([2, 3])
    const stopped = run(1200)
    expect(stopped.map((h) => h.target)).toEqual([2])
    const rm = w.rangeMod
    for (const hs of [through, stopped, run(1100), run(1120), run(1130)]) {
      const h = hs[0] as NonNullable<(typeof hs)[0]>
      const wall = (h.path as NonNullable<typeof h.path>).walls[0] as {
        dist: number
        exitDist: number
      }
      const expected = Math.floor(
        Math.floor(Math.floor(w.damage * rm ** (wall.dist / 500)) * 0.5) *
          rm ** ((h.dist - wall.exitDist) / 500),
      )
      expect(
        chainBaseDamages(w.damage, rm, [
          { od: h.dist, dist: h.dist, exit: h.exit, path: h.path },
        ])[0],
      ).toBe(expected)
    }
  })
})

describe('penetration distance gate (1.169: ONE segment length, strictly greater than the gate stops)', () => {
  const w = new World([[100, -50, 0, 107.9, 50, 200]])
  const t = [body(140, 0, 0)]
  const m4 = spec('m4a1')
  it('a wall 100u from the segment start passes a gate of 100 and stops at a gate of 99', () => {
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, { ...m4, distance: 100 }).kind).toBe(
      'player',
    )
    expect(traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], t, 1, 8192, { ...m4, distance: 99 }).kind).toBe(
      'world',
    )
  })
  it('the 5.56mm 4000u gate: a wall 4000u away is penetrated, one 4001u away is not', () => {
    const at4000 = new World([[4000, -50, 0, 4007.9, 50, 200]])
    expect(traceShot(at4000, [0, 0, HEAD_Z], [1, 0, 0], [body(4040, 0, 0)], 1, 8192, m4).kind).toBe(
      'player',
    )
    const at4001 = new World([[4001, -50, 0, 4008.9, 50, 200]])
    expect(traceShot(at4001, [0, 0, HEAD_Z], [1, 0, 0], [body(4040, 0, 0)], 1, 8192, m4).kind).toBe(
      'world',
    )
  })
})

describe('ledger: both measured arena walls are 0.5, concrete-type', () => {
  it('the ledge wall texture is found by the face lookup and classifies as concrete', () => {
    // The wall's west face at x=-2464, mid-wall.
    expect(surfaceTexture([-2464, 200, 277], [-1, 0, 0])).toMatch(/game_fj2dk/)
    expect(MATERIALS.concrete.dmgMod).toBe(0.5)
  })
})

describe('reference material table (issue #5 comment 7376938972; table-driven, unmeasured on this map)', () => {
  it('dmgMod: concrete 0.5, wood 0.6, metal 0.2, grate 0.4, vent 0.45, computer 0.45, tile 0.3', () => {
    expect(Object.fromEntries(Object.entries(MATERIALS).map(([k, v]) => [k, v.dmgMod]))).toEqual({
      concrete: 0.5,
      wood: 0.6,
      metal: 0.2,
      grate: 0.4,
      vent: 0.45,
      computer: 0.45,
      tile: 0.3,
      dirt: 0.5, // rig-measured (issue #68): dirt hits the reference default branch
    })
  })
  it('power decay: concrete 0.25, metal 0.15, grate/vent 0.5, tile 0.65, computer 0.4', () => {
    expect([
      MATERIALS.concrete.powerDecay,
      MATERIALS.metal.powerDecay,
      MATERIALS.grate.powerDecay,
      MATERIALS.vent.powerDecay,
      MATERIALS.tile.powerDecay,
      MATERIALS.computer.powerDecay,
    ]).toEqual([0.25, 0.15, 0.5, 0.5, 0.65, 0.4])
  })
  const slab = (material: 'metal' | 'wood'): RayWorld => {
    const w = new World([[100, -50, 0, 104.9, 50, 200]])
    return {
      raycast: (o, d, m) => w.raycast(o, d, m),
      surface: (o, d, m) => {
        const dist = w.raycast(o, d, m)
        return dist === Number.POSITIVE_INFINITY ? null : { dist, material, inset: 0 }
      },
    }
  }
  it('a non-0.5 material changes the chain: metal 31 > 6 > 5, wood 31 > 18 > 17 (hand arithmetic, 4.9u slab)', () => {
    for (const [m, want] of [
      ['metal', 5],
      ['wood', 17],
    ] as const) {
      const h = traceShot(
        slab(m),
        [0, 0, HEAD_Z],
        [1, 0, 0],
        [body(200, 0, 0)],
        1,
        8192,
        spec('m4a1'),
      )
      expect(h.kind).toBe('player')
      const r = computeDamage(weapon('m4a1'), 'chest', 0, none, 32, 0.97, h.path)
      expect(r.health).toBe(want)
    }
  })
  it('metal power decay shrinks the jump below concrete (5 vs 8 for 5.56mm)', () => {
    // M4A1 jump: concrete int(35x0.25)=8, metal int(35x0.15)=5.
    expect([penetrationJump(35, 'concrete'), penetrationJump(35, 'metal')]).toEqual([8, 5])
  })
})

describe('the sandbag wall is dirt-class (issue #68, rig-measured 20261203)', () => {
  // Rig: out_snbag2 emplacement on the west plateau, 16u wall (y 416..432 at x=-2572, z 224..304),
  // both players on the z=224 floor, shot along -y at chest height, 80u total (28u air + 16u wall
  // + 36u air). M4A1, 6 shots: 5x D 13.9999 arm + 1x D 55.9999 head = 14/56 applied. Chain
  // int(32x0.97^(28/500))=31, int(31x0.5)=15, int(15x0.97^(17/500))=14. The entry jump cleared the
  // full 16u in one hop: dirt does not decay penetration power (reference default branch).
  it('out_snbag2 classifies as dirt (tile-variant prefixes strip the usual way)', () => {
    expect(materialOfTexture('out_snbag2')).toBe('dirt')
    expect(materialOfTexture('-0out_snbag2')).toBe('dirt')
  })
  it('dirt: dmgMod 0.5 and no power decay, so the entry jump is the full ammo power', () => {
    expect(MATERIALS.dirt).toEqual({ dmgMod: 0.5, powerDecay: 1.0 })
    expect(penetrationJump(AMMO['556mm']?.power as number, 'dirt')).toBe(35)
    expect(penetrationJump(AMMO['338mag']?.power as number, 'dirt')).toBe(45)
  })
  it('the real wall classifies dirt through the world surface seam', () => {
    const hit = arena.world.surface?.([-2572, 460, 277], [0, -1, 0], 100)
    expect(hit?.material).toBe('dirt')
  })
  it('through the real sandbag wall: one wall, no interior re-hit, chain 31 > 15 > 14, applied 14', () => {
    const h = traceShot(
      arena.world,
      [-2572, 432 + 28, 224 + 53],
      [0, -1, 0],
      // Faces +y into the shot: the rig's hg is BINARY-LOGGED - 5/6 taps landed "arm" (issue #68
      // header) - and per-bone onehanded reproduces exactly that: the level ray meets the aiming L
      // Hand first (entry plane x 34.3709 along the z-53 ray, seq 19). The union-era chest
      // assertion was the damage-equal stand-in the envelopes forced. Near face 36u past the exit:
      // origin = exit 416 - 36 - hand face 34.3709 = 345.6291 (finalDist 17 from the 397 retrace).
      [body(-2572, 345.6291, 224, 90)],
      1,
      8192,
      spec('m4a1'),
    )
    expect(h).toMatchObject({ kind: 'player', group: 'arms' })
    const path = h.path as NonNullable<typeof h.path>
    expect(path.walls.length).toBe(1)
    expect(penetrationChain(32, 0.97, path)).toEqual([31, 15, 14])
    expect(computeDamage(weapon('m4a1'), 'arms', 0, none, 32, 0.97, path).health).toBe(14)
  })
  it('the AWP through the same wall: chain 114 > 57 > 56, applied 56', () => {
    // Same rig geometry, AWP: 28u air in, the 45u entry jump clears the 16u wall and lands ~7u
    // short of the chest. int(115x0.99^(28/500))=114, int(114x0.5)=57, int(57x0.99^(7/500))=56.
    const h = traceShot(
      arena.world,
      [-2572, 460, 277],
      [0, -1, 0],
      [body(-2572, 345.6291, 224, 90)], // same victim as the M4 pin (one rig session): hand face at 380, 7u past the 387 retrace
      1,
      8192,
      spec('awp'),
    )
    // hg provenance (judge 12-05 (d)): damage-inferred (issue #68 logs no hitgroup for the AWP
    // run) and damage-equal (chest/arms both x1), so this pin asserts the DAMAGE only; hg stays
    // a comment: the sim lands arms under the facing reconstruction (as the M4 run binary-logged).
    const path = h.path as NonNullable<typeof h.path>
    expect(penetrationChain(115, 0.99, path)).toEqual([114, 57, 56])
    expect(computeDamage(weapon('awp'), 'chest', 0, none, 115, 0.99, path).health).toBe(56)
  })
  it('a concrete wall of the same 16u thickness also passes the M4A1, with one wall-charge (#71)', () => {
    // Corrected rule: concrete vs dirt differ in the JUMP (8 vs 35), not in whether a 16u wall
    // stops the bullet: a single solid never re-hits, so both pass. Chain int(32x0.97^(100/500))=31,
    // int(31x0.5)=15, int(15x0.97^(178/500))=14.
    const w = new World([[100, -50, 0, 116, 50, 200]])
    const h = traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], [body(300, 0, 0)], 1, 8192, spec('m4a1'))
    expect(h.kind).toBe('player')
    expect((h.path as NonNullable<typeof h.path>).walls.length).toBe(1)
  })
  it('a 16u dirt slab of the same geometry passes in one hop (box world)', () => {
    const boxes = new World([[100, -50, 0, 116, 50, 200]])
    const w: RayWorld = {
      raycast: (o, d, m) => boxes.raycast(o, d, m),
      surface: (o, d, m) => {
        const dist = boxes.raycast(o, d, m)
        return dist === Number.POSITIVE_INFINITY ? null : { dist, material: 'dirt', inset: 0 }
      },
    }
    const h = traceShot(w, [0, 0, HEAD_Z], [1, 0, 0], [body(300, 0, 0)], 1, 8192, spec('m4a1'))
    expect(h.kind).toBe('player')
    expect((h.path as NonNullable<typeof h.path>).walls.length).toBe(1)
  })
  it('pen counts unchanged: pen-1 guns never pass the sandbag wall; the AWP (pen 3) passes', () => {
    const t = [body(-2572, 416 - 36 - 14, 224)]
    for (const id of ['usp', 'glock18'])
      expect(traceShot(arena.world, [-2572, 460, 277], [0, -1, 0], t, 1, 8192, spec(id)).kind).toBe(
        'world',
      )
    expect(
      traceShot(arena.world, [-2572, 460, 277], [0, -1, 0], t, 1, 8192, spec('awp')).kind,
    ).toBe('player')
  })
})
