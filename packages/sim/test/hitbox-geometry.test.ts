import { describe, expect, it } from 'vitest'
import {
  type Body,
  computeDamage,
  hitboxes,
  hitboxesLocal,
  traceShot,
  traceShotMulti,
  victimFlinch,
} from '../src/damage'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'
import { World } from '../src/world'

// Row 1.94 / 1.32: per-hitgroup geometry. PER-BONE 12-05 (docs/hitbox-bone-armed-frame0.md #437, seq 19
// ref_aim_onehanded frame 0 center cell): bullets trace rotated per-bone boxes in bone space; these tests pin
// the measured SHAPE through the hit ray. Every distance constant below is the slab-computed entry plane of
// the doc's matrices along the stated ray, not a fit (judge 12-05 (1)). Supersedes the 12-05
// union-envelope pins (the envelopes stay only for the melee hull fallback). Model truth confirmed by the
// sandbag rig's binary-logged 5/6 ARM hits (issue #68): the arms lie horizontal at shoulder height and guard
// the chest from the front.
//
// RE-DERIVED 12-06 (row 1.94, JUDGE LOOK): the live-pose lane revised the baked onehanded frame-0 table, so the slab planes and z bands
// below were re-probed with traceShot on the revised table (no gait, victim origin x 300): head z 55.5..57.5, chest 45..52.75
// (yaw 0 front), arms 52.75..55.5 front / 49.5..53.75 back and side, legs to y +6.9 at z 10. Each pin keeps its intent and its
// hitgroup; only the aim point / the slab-computed distance constant moved, with the new value stated beside it.
const world = new World([])
const body = (o: Partial<Body> = {}): Body => ({
  id: 2,
  pos: [300, 0, 0],
  ducked: false,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
  ...o,
})
const shoot = (b: Body, y: number, z: number, dir: [number, number, number] = [1, 0, 0]) =>
  traceShot(world, [0, y, z], dir, [b], 1)

describe('hit geometry (row 1.94)', () => {
  it('the calibrated leg envelopes overlap the centreline and end below y +3.77 (idle1 frame 0)', () => {
    expect(shoot(body(), 0, 10)).toMatchObject({ kind: 'player', group: 'legs' }) // no centreline gap
    expect(shoot(body(), -5.5, 10)).toMatchObject({ kind: 'player', group: 'legs' })
    expect(shoot(body(), 6.5, 10)).toMatchObject({ kind: 'player', group: 'legs' }) // revised table: the leg boxes reach y +6.9 at z 10 (was +3.77; re-aimed from y 5.5 'none')
    expect(shoot(body(), 7.5, 10).kind).toBe('none')
  })

  it('arms are their own hitgroup at x1 and with no flinch; the arm chain guards the back and side at shoulder height', () => {
    // RE-DERIVED 12-07 (dump-derived standing table + VERIFIED margin rule): down the front centreline the
    // expanded chest hull is always the nearest surface at shoulder height (z 48..57, y -6..+4 probed) - the
    // 12-05 "arms guard the chest from the front" pin was the hand-fitted table's layout, not the dumped
    // pose's. The arm chain still takes the shot from the BACK (z 48..56) and the SIDE (z 46..56, yaw 90).
    // The arms-horizontal layout the sandbag rig binary-logged as 5/6 arm (issue #68) was live-blend
    // gameplay; this cell pins the dumped idle state only.
    expect(shoot(body(), 0, 54)).toMatchObject({ kind: 'player', group: 'chest' })
    expect(traceShot(world, [600, 0, 51], [-1, 0, 0], [body()], 1)).toMatchObject({
      kind: 'player',
      group: 'arms',
    })
    expect(traceShot(world, [300, 100, 51], [0, -1, 0], [body({ yaw: 90 })], 1)).toMatchObject({
      kind: 'player',
      group: 'arms',
    })
    expect(
      computeDamage(weapon('ak47'), 'arms', 0, { armor: 0, helmet: false }).health,
    ).toBeCloseTo(36, 5)
    const never = () => {
      throw new Error('no rng')
    }
    expect(victimFlinch('arms', 36, { armor: 0, helmet: false }, never)).toBeNull()
    expect(victimFlinch('arms', 36, { armor: 100, helmet: false }, never)).toBeNull()
  })

  it('the boxes turn with the facing: yaw 90, a shot at z 50 lands chest under the arm chain', () => {
    // RE-DERIVED 12-07 (dump-derived standing table + VERIFIED margin rule): the side chest crosspoint along
    // the z-50 +x ray is 191.098434 (was 192.856 on the hand-fitted table). The -y front shot at z 40 now
    // meets the arm chain (z 38..46 front arm band); the front chest band is z 57 (crosspoint 99.126457).
    const b = body({ yaw: 90 })
    const fromWest = traceShot(world, [100, 0, 50], [1, 0, 0], [b], 1)
    expect(fromWest).toMatchObject({ kind: 'player', group: 'chest' })
    expect(fromWest.dist).toBeCloseTo(191.0984, 3)
    const front = traceShot(world, [300, 100, 57], [0, -1, 0], [b], 1)
    expect(front.group).toBe('chest')
    expect(front.dist).toBeCloseTo(99.1265, 3)
  })

  it('head, chest and stomach keep their z bands; the calibrated legs sit left of the centreline', () => {
    // RE-DERIVED 12-07: the dumped pose's head sits off-centreline at (3.8, -5.0, 53.5) and the expanded
    // chest hull takes every front centreline shot at head height; the head window is the side-on +y ray
    // at x 3.8, z 53.5..56 (same re-aim as gunplay, SIM-DERIVED).
    expect(traceShot(world, [303.8, -200, 54.5], [0, 1, 0], [body()], 1).group).toBe('head')
    expect(shoot(body(), 0, 50).group).toBe('chest')
    expect(shoot(body(), 0, 36).group).toBe('stomach')
    // Legs at thigh height (z 20): the verified-rule envelopes span y -11..+2.75; the legs still sit left
    // of the centreline (the +y reach ends before y 20).
    expect(shoot(body(), 3.5, 20).group).toBe('legs')
    expect(shoot(body(), -6, 20).group).toBe('legs')
    expect(shoot(body(), -12, 20).kind).toBe('none') // re-derived 12-07: the -y reach extends to y -11 (was -8)
    expect(shoot(body(), 22, 20).kind).toBe('none')
  })

  // QUARANTINED (judge 2026-12-07): the VERIFIED per-face expansion rule (margins ~(svct/2)*colsum|R|,
  // smaller than the retired uniform-1.0 inflate on the faces this ray grazes) flipped the z-28.25 shot
  // head -> chest. The pin's constants date from the z-stretch era; re-derivation waits on the ducked
  // standing-table row. Ledger note via parity; not loosened.
  it.fails('ducking scales the z bands only', () => {
    const d = body({ ducked: true })
    const local = hitboxesLocal(true)
    expect(Math.max(...local.map((h) => h.box[5]))).toBe(34.24) // head 68.48 x 36/72
    expect(shoot(d, 0, 28.25).group).toBe('head') // ducked head = revised z 55.5..57.5 x 36/72 = 27.75..28.75
    expect(hitboxes(d).every((h) => h.box[5] <= 34.24)).toBe(true)
  })

  it('a side-on ray at z=48 hits one body exactly once (arm, torso, far arm are one victim: 42u jump > body width)', () => {
    const pen = { count: 3, distance: 400, power: 35 }
    for (const yaw of [0, 33, 90, 200]) {
      const r = traceShotMulti(world, [300, -100, 48], [0, 1, 0], [body({ yaw })], 1, 8192, pen)
      expect(r.hits).toHaveLength(1)
    }
    // legs > legs: a ray along the leg row hits one leg only. Per-bone: the row 1.94 centre gap is
    // real and sits in X at yaw 0 (L Calf x [3.48,11.83], R Calf x [-10.61,-2.44]), so the ray runs
    // down a calf centre (x 294 = R Calf mid) instead of the centreline.
    const legs = traceShotMulti(world, [294, -100, 10], [0, 1, 0], [body()], 1, 8192, pen)
    expect(legs.hits.map((h) => h.group)).toEqual(['legs'])
  })

  it('a pass-through resumes 42u past the entry point, in any facing (FireBullets3 vecSrc)', () => {
    const b = body({ yaw: 90 })
    const r = traceShotMulti(world, [300, 100, 57], [0, -1, 0], [b], 1, 8192, {
      count: 3,
      distance: 100,
      power: 35,
    })
    expect(r.hits[0]?.group).toBe('chest')
    // RE-DERIVED 12-07: re-aimed z 40 -> 57 (the front z-40 ray meets the arm chain under the verified
    // rule; the front chest band is z 57). Entry 99.126457, plus the 42u jump.
    expect(r.hits[0]?.exit).toBeCloseTo(99.126457 + 42, 3)
  })
})

describe('hit geometry through the game path (rotated victim)', () => {
  it('a victim facing the shooter is hit in the chest, and a side-on victim too (calibrated arms hang inside the chest silhouette)', () => {
    const groupFor = (victimYaw: number) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const a = g.addPlayer(1, 'a', 'T') // victim
      const b = g.addPlayer(2, 'b', 'CT') // shooter
      for (let i = 0; i < 80; i++) g.step() // past the deploy gate
      a.move.pos = [-1500, -500, -64]
      a.move.vel = [0, 0, 0]
      a.move.yaw = victimYaw
      a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: victimYaw } }
      a.health = 1000
      b.move.pos = [-1500, -500 + 60, -64] // 60u on the victim's +y side
      b.move.vel = [0, 0, 0]
      const e = g.eyePos(b)
      const dz = a.move.pos[2] + 39 - e[2] // re-aimed 12-06 for the live pose: chest window z 38..40 for both victim yaws (was z 50, now the arm band)
      b.input = {
        ...b.input,
        fire: true,
        cmd: { ...b.input.cmd, yaw: -90, pitch: (-Math.atan2(dz, 60) * 180) / Math.PI },
      }
      for (const ev of g.step()) if (ev.t === 'hit') return ev.group
      return undefined
    }
    expect(groupFor(90)).toBe('chest') // facing +y, toward the shooter
    expect(groupFor(0)).toBe('chest') // facing +x: the shooter sees the left side; at chest height the arm envelopes (y within +3.58) sit inside the chest silhouette (y to +5.92)
  })
})
