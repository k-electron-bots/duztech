import { describe, expect, it } from 'vitest'
import { type Body, liveBoxes, traceHitboxes, traceShot } from '../src/damage'
import { CROUCH_ONEHANDED_SETTLED } from '../src/hitbox-bones-crouch'
import { loadArena } from '../src/maps/arena'

// Row 1.327 (judge-ruled 2026-12-08): ducked victims play the STANDING flinch sequences
// (player.cpp:2937-2968: no FL_DUCKING branch on flinch selection; contrast crouch_die :3074; the flinch
// holds till m_flFlinchTime :2673, then gait returns to crouch_aim). The standing dumped grids are the
// correct pose by construction - no new rig capture. Quirk (ledger): during a ducked flinch the abs box
// STAYS the ducked 50, so the standing flinch head hitbox can poke above the 50 box; that is faithful.
// Failing-first cells per the judge: ducked + flinching asserts the standing flinch grids; ducked outside
// a flinch asserts the crouch tables.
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

// Open floor corridor (the melee tests' spot): a level 48u ray here hits no world geometry.
const A: [number, number, number] = [-2350, -416, -64]

describe('ducked flinch pose (row 1.327)', () => {
  it('a ducked gut-flinching (99) victim traces the STANDING flinch grid', () => {
    expect(liveBoxes(body({ ducked: true, painSeq: 99 }))).toEqual(liveBoxes(body({ painSeq: 99 })))
  })
  it('a ducked head-flinching (100) rifle victim traces the STANDING head-flinch grid', () => {
    expect(liveBoxes(body({ ducked: true, pose: 'rifle', painSeq: 100 }))).toEqual(
      liveBoxes(body({ pose: 'rifle', painSeq: 100 })),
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
  it('trace-level: a level shot at the standing flinch head hits a ducked gut-flinching victim', () => {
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
    const origin: [number, number, number] = [A[0] - 48, A[1] + p[1], A[2] + p[2]]
    // The flinch pose can lean the head into the chest box's approach, so assert the ruling directly:
    // the ducked flinching victim is hittable at this standing-pose point and reads the SAME group as
    // its standing twin, where the crouch tables (ducked, no flinch) would MISS entirely.
    const ducked = traceShot(
      world,
      origin,
      [1, 0, 0],
      [body({ ducked: true, painSeq: 99, pos: [...A] })],
      1,
    )
    const standing = traceShot(world, origin, [1, 0, 0], [body({ painSeq: 99, pos: [...A] })], 1)
    const crouchPath = traceShot(world, origin, [1, 0, 0], [body({ ducked: true, pos: [...A] })], 1)
    expect(ducked.kind).toBe('player')
    expect(ducked.group).toBe(standing.group)
    expect(crouchPath.kind).not.toBe('player') // misses the victim (travels on to the world)
  })
})
