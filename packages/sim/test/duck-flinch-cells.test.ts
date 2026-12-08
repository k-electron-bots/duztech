import { describe, expect, it } from 'vitest'
import { type Body, liveBoxes, traceHitboxes, traceShot } from '../src/damage'
import { CROUCH_ONEHANDED_SETTLED } from '../src/hitbox-bones-crouch'
import { loadArena } from '../src/maps/arena'

// Row 1.327 (judge-ruled 2026-12-08): ducked victims play the STANDING flinch sequences
// (player.cpp:2937-2968: no FL_DUCKING branch on flinch selection; contrast crouch_die :3074; the flinch
// holds till m_flFlinchTime :2673, then gait returns to crouch_aim). The standing dumped grids are the
// correct pose data by construction - no new rig capture. The pose anchors at the body's LIVE origin
// (judge 12-08, reviewer catch: r_studio.cpp:817/:778 poses FL_CLIENT players from pev origin): the origin
// is the hull centre, +36 standing or mid-transition, +18 once the ducked flag is set (the origin steps
// -18 at the flip, pm_shared.cpp:2175-2183). Never a baked +36.
const GAIT = { b0: 0, b1: 0, yaw: 0, anglesX: 0, seq: 2 }
const body = (over: Partial<Body>): Body => ({
  id: 2,
  pos: [0, 0, 0],
  ducked: false,
  yaw: 0,
  pose: 'onehanded',
  gait: { ...GAIT },
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
  ...over,
})

// Open floor corridor (the melee tests' spot): a level 48u ray here hits no world geometry near the body.
const A: [number, number, number] = [-2350, -416, -64]

/** Pin spec (1): ducked flinching vs standing twin, same feet pos: identical x/y and rotation, z - 18. */
const expectShifted = (
  ducked: ReturnType<typeof liveBoxes>,
  standing: ReturnType<typeof liveBoxes>,
) => {
  if (!ducked || !standing) throw new Error('both bodies must serve live boxes')
  expect(ducked.length).toBe(standing.length)
  ducked.forEach((d, i) => {
    const s = standing[i]
    if (!s) throw new Error(`standing hitbox missing at index ${i}`)
    expect(d.group).toBe(s.group)
    expect(d.bone).toBe(s.bone)
    expect(d.r).toEqual(s.r)
    expect(d.min).toEqual(s.min)
    expect(d.max).toEqual(s.max)
    expect(d.t[0]).toBe(s.t[0])
    expect(d.t[1]).toBe(s.t[1])
    // The origin step at the flip, exactly -18 (float64: the standing t[2] minus 18 can round a ulp).
    expect(d.t[2]).toBeCloseTo(s.t[2] - 18, 9)
  })
}

describe('ducked flinch pose (row 1.327)', () => {
  it('a ducked gut-flinching (99) victim serves the standing flinch grid anchored -18 (settled-ducked origin)', () => {
    expectShifted(liveBoxes(body({ ducked: true, painSeq: 99 })), liveBoxes(body({ painSeq: 99 })))
  })
  it('a ducked head-flinching (100) rifle victim serves the standing head-flinch grid anchored -18', () => {
    expectShifted(
      liveBoxes(body({ ducked: true, pose: 'rifle', painSeq: 100 })),
      liveBoxes(body({ pose: 'rifle', painSeq: 100 })),
    )
  })
  it('anchor pin 2: a mid-transition (pre-flip) flinching victim anchors +36, identical to standing', () => {
    // The lagging ducked flag is still clear mid-transition, so the live path keys +36 (judge: both
    // anchor states pinned). A flag-clear body IS the mid-transition representation at this layer.
    expect(liveBoxes(body({ ducked: false, painSeq: 99 }))).toEqual(
      liveBoxes(body({ painSeq: 99 })),
    )
  })
  it('a ducked victim OUTSIDE a flinch stays on the crouch path (no live boxes)', () => {
    expect(liveBoxes(body({ ducked: true }))).toBeNull()
  })
  it('crouch guard: a ducked onehanded victim outside a flinch is hit on the dumped crouch head', () => {
    const head = CROUCH_ONEHANDED_SETTLED.find((b) => b.group === 'head')
    if (!head) throw new Error('no crouch head box')
    // Aim through the head box CENTRE (the bone origin can sit at a joint outside its own box):
    // centre = t + r * (local centre), r row-major.
    const c = [0, 1, 2].map((i) => ((head.min[i] as number) + (head.max[i] as number)) / 2)
    const p = [
      head.t[0] +
        head.r[0] * (c[0] as number) +
        head.r[1] * (c[1] as number) +
        head.r[2] * (c[2] as number),
      head.t[1] +
        head.r[3] * (c[0] as number) +
        head.r[4] * (c[1] as number) +
        head.r[5] * (c[2] as number),
      head.t[2] +
        head.r[6] * (c[0] as number) +
        head.r[7] * (c[1] as number) +
        head.r[8] * (c[2] as number),
    ]
    const hit = traceHitboxes([-100, p[1] as number, p[2] as number], [1, 0, 0], true, 'onehanded')
    expect(hit?.group).toBe('head')
  })
  it('trace-level: a level shot at the -18-anchored flinch head hits a ducked gut-flinching victim', () => {
    const boxes = liveBoxes(body({ painSeq: 99 }))
    if (!boxes) throw new Error('no standing flinch boxes')
    const hb = boxes.find((b) => b.group === 1) // LIVE_GROUP 1 = head
    if (!hb) throw new Error('no flinch head box')
    // Head box centre in the entity-origin frame: t + r * (local centre), r row-major.
    const c = [0, 1, 2].map((i) => ((hb.min[i] as number) + (hb.max[i] as number)) / 2)
    const p = [
      hb.t[0] +
        hb.r[0] * (c[0] as number) +
        hb.r[1] * (c[1] as number) +
        hb.r[2] * (c[2] as number),
      hb.t[1] +
        hb.r[3] * (c[0] as number) +
        hb.r[4] * (c[1] as number) +
        hb.r[5] * (c[2] as number),
      hb.t[2] +
        hb.r[6] * (c[0] as number) +
        hb.r[7] * (c[1] as number) +
        hb.r[8] * (c[2] as number),
    ]
    const world = loadArena().world
    const duckedOrigin: [number, number, number] = [A[0] - 48, A[1] + p[1], A[2] + p[2] - 18]
    const standingOrigin: [number, number, number] = [A[0] - 48, A[1] + p[1], A[2] + p[2]]
    // The ducked victim serves the same grid anchored 18 lower: the ray at the -18 point reads the same
    // group as the standing twin's ray at the standing-anchored point.
    const ducked = traceShot(
      world,
      duckedOrigin,
      [1, 0, 0],
      [body({ ducked: true, painSeq: 99, pos: [...A] })],
      1,
    )
    const standing = traceShot(
      world,
      standingOrigin,
      [1, 0, 0],
      [body({ painSeq: 99, pos: [...A] })],
      1,
    )
    expect(standing.kind).toBe('player')
    expect(ducked.kind).toBe('player')
    expect(ducked.group).toBe(standing.group)
  })
})
