import { describe, expect, it } from 'vitest'
import { type Body, traceShotMulti } from '../src/damage'
import { type PoseBox, poseBoxes, traceLiveHull } from '../src/pose'
import type { Vec3 } from '../src/vec'
import type { RayWorld } from '../src/world'

// Live-path containment semantics (judge 12-08 edge rules, ported from the #929 table path to
// traceLiveHull / the traceShotMulti live branch in this PR):
// - a segment whose ORIGINAL vecSrc starts inside a victim's svct-expanded bone box registers a
//   containment (fraction 1.0, hit group of the LAST containing box) that materializes at the OUTER
//   trace's stop; no world stop in range = miss (cbase.cpp:1244, row 1.327);
// - a nearer entry supersedes the fraction-1.0 containment registration (the per-hitbox copy
//   condition), and a box entered at the marched-out exit face is a NORMAL entry at the face
//   (t = skip from src), never a containment.

// --- Cell 1: MEASURED supersession, fixture oracle/duel/containment-cell ce-g-awp-r4/r4b (n=2, #943).
// Victim awp-armed, walking backward (live gait): DUZPOSE at hit gaityaw=360.00000 blend0=128 blend1=127
// seq=33 gaitseq=4 ang=0, org=(-1965.0490,-987.9900,-27.9688). The post-jump vecSrc
// (-1964.0238,-985.0073,-22.0307) sits inside the expanded chest cluster; the engine (DUZHITF) registers
// hg=4 (left arm) at dist 4.26411 / frac 0.0007047, dmg 84: the rotated left-arm entry SUPERSEDES the
// chest containment. The sim's live-trace frame is feet-anchored (entity origin = feet + 36).
// HONESTY NOTE: this cell is also green on the pre-port trace - the supersession itself comes from the
// per-hitbox copy condition, which the port does not change. It pins the MEASURED resolution against
// regressions; the failing-first evidence for the semantic change is cells 2-5.
const CE_G_BOXES = poseBoxes(128, 127, 360.0, 0, 4, 'rifle')
const CE_G_FEET = [-1965.049, -987.99, -27.9688 - 36]
const CE_G_SRC = [-1964.0238, -985.0073, -22.0307]
const CE_G_DIR = [0.9997001, -0.0000436, -0.0666317]

// --- Synthetic live-pose fixtures (cells 2-6, [R] judge, domain-local): a standing rifle-posed body,
// idle gait, feet at a chosen spot.
const rifleBoxes = () => poseBoxes(128, 127, 0, 0, 1, 'rifle')
const boxCenter = (hb: PoseBox): Vec3 => {
  const mid = [0, 1, 2].map((i) => ((hb.min[i] as number) + (hb.max[i] as number)) / 2)
  return [0, 1, 2].map(
    (i) =>
      (hb.t[i] as number) +
      [0, 1, 2].reduce((s, j) => s + (hb.r[3 * i + j] as number) * (mid[j] as number), 0),
  ) as Vec3
}
const groupCenter = (boxes: PoseBox[], group: number): Vec3 => {
  const hb = boxes.find((b) => b.group === group)
  if (!hb) throw new Error(`no box for group ${group}`)
  return boxCenter(hb)
}
const liveBody = (feet: Vec3): Body => ({
  id: 1,
  pos: feet,
  ducked: false,
  pose: 'rifle',
  gait: { b0: 128, b1: 127, yaw: 0, anglesX: 0, seq: 1 },
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
})

describe('ce-g-awp-r4 live-gait supersession (MEASURED, n=2)', () => {
  it('the rotated left-arm entry supersedes the chest containment: hg=4, bone 9, t = 4.26411', () => {
    const o = CE_G_SRC.map((v, i) => v - (CE_G_FEET[i] as number))
    const r = traceLiveHull(CE_G_BOXES, o, CE_G_DIR)
    expect(r).not.toBeNull()
    expect(r?.contains).toBeUndefined()
    expect(r?.group).toBe(4)
    expect(r?.bone).toBe(9)
    expect(r?.t).toBeCloseTo(4.26411, 3)
  })
})

describe('live-path containment registration (synthetic, [R] judge)', () => {
  it('trace level: a start inside a box returns the containment marker, not a t=0 hit', () => {
    const boxes = rifleBoxes()
    const o = groupCenter(boxes, 1) // head-box centre, ray straight up: no other box along the ray
    const r = traceLiveHull(boxes, o, [0, 0, 1])
    expect(r?.contains).toBe(true)
    expect(r?.group).toBe(1)
    expect(r?.t).toBe(8192) // fraction 1.0 x length: the caller applies the outer trace's stop
  })
  it('caller level: containment materializes at the outer world stop', () => {
    const boxes = rifleBoxes()
    const c = groupCenter(boxes, 1)
    const feet: Vec3 = [0, 0, 0]
    const origin = c.map((v, i) => v + (feet[i] as number)) as Vec3
    const world: RayWorld = { raycast: () => 50 }
    const r = traceShotMulti(world, origin, [0, 0, 1], [liveBody(feet)], 99)
    expect(r.hits).toHaveLength(1)
    expect(r.hits[0]?.kind).toBe('player')
    expect(r.hits[0]?.group).toBe('head')
    expect(r.hits[0]?.dist).toBeCloseTo(50, 9)
  })
  it('caller level: containment with no world stop in range is a miss (fraction 1.0 x 1.0)', () => {
    const boxes = rifleBoxes()
    const c = groupCenter(boxes, 1)
    const feet: Vec3 = [0, 0, 0]
    const origin = c.map((v, i) => v + (feet[i] as number)) as Vec3
    const world: RayWorld = { raycast: () => Number.POSITIVE_INFINITY }
    const r = traceShotMulti(world, origin, [0, 0, 1], [liveBody(feet)], 99)
    expect(r.hits).toHaveLength(0)
    expect(r.terminal.kind).toBe('none')
  })
  it('caller level: containment keys on the ORIGINAL vecSrc through a world-solid march', () => {
    const boxes = rifleBoxes()
    const c = groupCenter(boxes, 1)
    const src: Vec3 = [-20, 0, 0] // inside the wall slab (x < 0) AND inside the head box
    const feet = src.map((v, i) => v - (c[i] as number)) as Vec3
    const world: RayWorld = { raycast: () => 100, inside: (p) => (p[0] as number) < 0 }
    const r = traceShotMulti(world, src, [1, 0, 0], [liveBody(feet)], 99)
    // The marched origin (x ~ 0.03) is PAST the victim; the hit still registers from vecSrc at the
    // outer trace's stop: march-out 20.03125 + 100.
    expect(r.hits).toHaveLength(1)
    expect(r.hits[0]?.kind).toBe('player')
    expect(r.hits[0]?.group).toBe('head')
    expect(r.hits[0]?.dist).toBeCloseTo(120.03125, 2)
  })
  it('caller level: a box entered at the marched-out exit face is a normal entry at the face', () => {
    const boxes = rifleBoxes()
    const c = groupCenter(boxes, 1) // head centre at world [0,0,0]: the marched origin lands inside
    const feet = [0 - (c[0] as number), 0 - (c[1] as number), 0 - (c[2] as number)] as Vec3
    const src: Vec3 = [-10, 0, 0] // in the wall slab, OUTSIDE the chest box
    const world: RayWorld = { raycast: () => 1000, inside: (p) => (p[0] as number) < 0 }
    const r = traceShotMulti(world, src, [1, 0, 0], [liveBody(feet)], 99)
    // Guard pin: the pre-port t=0 read and the ported conversion agree numerically here (entry at
    // the exit face, t = skip); the cell keeps the rule pinned on the live path.
    expect(r.hits).toHaveLength(1)
    expect(r.hits[0]?.kind).toBe('player')
    expect(r.hits[0]?.group).toBe('head')
    expect(r.hits[0]?.dist).toBeCloseTo(10.03125, 2)
  })
})
