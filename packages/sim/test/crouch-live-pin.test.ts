import { describe, expect, it } from 'vitest'
import { type Body, bodyContains, liveBoxes } from '../src/damage'
import type { BoneBox } from '../src/hitbox-bones'
import { poseBoxes } from '../src/pose'
import {
  CROUCH_ONEHANDED_INTRO,
  CROUCH_ONEHANDED_SETTLED,
} from './fixtures/crouch-pins/hitbox-bones-crouch'
import {
  CROUCH_KNIFE_INTRO,
  CROUCH_KNIFE_SETTLED,
} from './fixtures/crouch-pins/hitbox-bones-crouch-knife'
import {
  CROUCH_RIFLE_INTRO,
  CROUCH_RIFLE_SETTLED,
} from './fixtures/crouch-pins/hitbox-bones-crouch-rifle'

// The dumped crouch tables (#871 onehanded, #914 rifle/knife; DUZHBM/DUZHBT rows of the hitbox-dump fixtures) were the
// ducked victims' hit geometry. The LIVE crouch path (pose.ts crouch* grids, crouch_aim_* cells, gaitsequence 2 crouch_idle,
// anchor originHalf 18) replaces them; the committed values stay here as ORACLE PINS: the live path at the dump's
// blends must reproduce every box of every pose. The dump's yaw blend is the float m_flYaw 53.25316 (angles.y 180, gait yaw
// 127.44363: CalculateYawBlend, player.cpp:9141-9178; the engine blends with the float, animation.cpp:1054-1055, not the
// integer byte), b1 = 127, body yaw 180 + 127.44363 (animation.cpp:1164-1169: the exporter's yaw is the victim's angles.y 180 plus the gait yaw 127.44363).
// The frame axis is invariant: the intro rows (pev->frame 0 / 76.76 / ... / 51.15) and the settled row all decode from
// the same frame-0 cells (the 2-frame crouch_aim_* sequences decode identically across frames), so one live pose serves
// every row and no duckFrame schedule is needed: the ducked flag, not the row count, selects the pose.
const B0 = 53.25316
const B1 = 127
const GAIT_YAW = 180 + 127.44363
const ROT_TOL = 1e-5
// Translation bar: 4 float32 ulp in the dump's WORLD frame (the tables are M * (t_world - org); the rig's bone origins sit at
// |x|,|y| in [1024, 2048) where one ulp is 1.22e-4, and the z of the bones at |z| < 64, ulp 3.8e-6 at most).
const T_TOL = [4 * 2 ** -13, 4 * 2 ** -13, 4 * 2 ** -18]

const CLASSES = [
  {
    cls: 'onehanded',
    grid: 'crouchOnehanded',
    intro: CROUCH_ONEHANDED_INTRO,
    settled: CROUCH_ONEHANDED_SETTLED,
  },
  { cls: 'rifle', grid: 'crouchRifle', intro: CROUCH_RIFLE_INTRO, settled: CROUCH_RIFLE_SETTLED },
  { cls: 'knife', grid: 'crouchKnife', intro: CROUCH_KNIFE_INTRO, settled: CROUCH_KNIFE_SETTLED },
] as const

const expectMatches = (
  table: readonly BoneBox[],
  grid: (typeof CLASSES)[number]['grid'],
  label: string,
) => {
  const live = poseBoxes(B0, B1, GAIT_YAW, 0, 2, grid, 0, 18)
  const byBone = new Map(live.map((b) => [b.bone, b]))
  expect(table.length).toBeGreaterThan(0)
  for (const tb of table) {
    const lb = byBone.get(tb.bone)
    if (!lb) throw new Error(`${label}: live path has no bone ${tb.bone}`)
    const groups = { head: [1], chest: [2], stomach: [3], arms: [4, 5], legs: [6, 7] }[tb.group]
    expect(groups, `${label} bone ${tb.bone} group`).toContain(lb.group)
    for (let i = 0; i < 9; i++)
      expect(
        Math.abs((lb.r[i] as number) - (tb.r[i] as number)),
        `${label} bone ${tb.bone} r${i}`,
      ).toBeLessThan(ROT_TOL)
    for (let i = 0; i < 3; i++) {
      const tol = T_TOL[i] as number
      expect(
        Math.abs((lb.t[i] as number) - (tb.t[i] as number)),
        `${label} bone ${tb.bone} t${i}`,
      ).toBeLessThan(tol)
    }
  }
}

describe('live crouch path reproduces the dumped crouch tables (oracle pins)', () => {
  for (const c of CLASSES) {
    it(`${c.cls}: settled pose`, () => expectMatches(c.settled, c.grid, `${c.cls} settled`))
    for (let k = 0; k < 5; k++)
      it(`${c.cls}: intro row ${k}`, () => {
        const t = c.intro[k]
        if (!t) throw new Error(`no intro ${k}`)
        expectMatches(t, c.grid, `${c.cls} intro ${k}`)
      })
  }
})

const body = (over: Partial<Body>): Body => ({
  id: 2,
  pos: [0, 0, 0],
  ducked: true,
  yaw: 0,
  pose: 'onehanded',
  gait: { b0: B0, b1: B1, yaw: GAIT_YAW, anglesX: 0, seq: 2 },
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
  ...over,
})

describe('ducked victim routing', () => {
  it('each wired class serves live crouch boxes anchored at the ducked origin (+18)', () => {
    for (const c of CLASSES) {
      const boxes = liveBoxes(body({ pose: c.cls }))
      expect(boxes, c.cls).not.toBeNull()
      expect(boxes).toEqual(poseBoxes(B0, B1, GAIT_YAW, 0, 2, c.grid, 0, 18))
    }
  })
  it('the crouch pose differs from the standing pose of the same class', () => {
    const d = liveBoxes(body({}))
    const s = liveBoxes(body({ ducked: false }))
    expect(d?.[0]?.t).not.toEqual(s?.[0]?.t)
  })
  it('elite (no crouch dump) keeps the z-stretch fallback', () => {
    expect(liveBoxes(body({ pose: 'dualpistols' }))).toBeNull()
  })
  it('a ducked body without gait falls to the table path', () => {
    expect(liveBoxes(body({ gait: undefined }))).toBeNull()
  })
  it('stab startsolid: a ducked body contains a point inside its crouch head box', () => {
    const boxes = liveBoxes(body({}))
    const hb = boxes?.find((b) => b.group === 1)
    if (!hb) throw new Error('no head')
    const c = [0, 1, 2].map((i) => ((hb.min[i] as number) + (hb.max[i] as number)) / 2)
    const p: [number, number, number] = [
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
    expect(bodyContains(body({}), p, [1, 0, 0])).toBe(true)
    expect(bodyContains(body({}), [p[0] - 200, p[1], p[2]], [1, 0, 0])).toBe(false)
  })
})
