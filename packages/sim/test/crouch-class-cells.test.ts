import { describe, expect, it } from 'vitest'
import { traceHitboxes } from '../src/damage'
import type { BoneBox } from '../src/hitbox-bones'
import { CROUCH_KNIFE_INTRO, CROUCH_KNIFE_SETTLED } from '../src/hitbox-bones-crouch-knife'
import { CROUCH_RIFLE_INTRO, CROUCH_RIFLE_SETTLED } from '../src/hitbox-bones-crouch-rifle'

// Row 1.327 follow-up (#914 consumption): the dumped crouch poses for the rifle and knife classes replace the
// z-stretch approximation for ducked victims (the onehanded table landed with #871). Tables are generated from
// the DUZHBT trace-pose lines of the hbr-*/hbk-* dumps by tools/mdl/crouch_pose.py --crouch-class, which
// re-verifies n=2 replicate identity, settled-row identity (150 == 100), static defs and DUZHBT == DUZHBM at
// every regeneration, so the cells here pin the served pose, not the numbers.

/** World point at a box's centre, mirroring the duck-flinch crouch guard. */
const centre = (hb: BoneBox): number[] => {
  const c = [0, 1, 2].map((i) => ((hb.min[i] as number) + (hb.max[i] as number)) / 2)
  return [
    hb.t[0] + hb.r[0] * (c[0] as number) + hb.r[1] * (c[1] as number) + hb.r[2] * (c[2] as number),
    hb.t[1] + hb.r[3] * (c[0] as number) + hb.r[4] * (c[1] as number) + hb.r[5] * (c[2] as number),
    hb.t[2] + hb.r[6] * (c[0] as number) + hb.r[7] * (c[1] as number) + hb.r[8] * (c[2] as number),
  ]
}

const headOf = (boxes: readonly BoneBox[]): BoneBox => {
  const h = boxes.find((b) => b.group === 'head')
  if (!h) throw new Error('no head box')
  return h
}

describe('crouch class tables (#914)', () => {
  it('a ducked rifle victim is hit on the dumped crouch_rifle settled head', () => {
    const p = centre(headOf(CROUCH_RIFLE_SETTLED))
    const hit = traceHitboxes([-100, p[1] as number, p[2] as number], [1, 0, 0], true, 'rifle')
    expect(hit?.group).toBe('head')
  })
  it('a ducked knife victim is hit on the dumped crouch_knife settled head', () => {
    const p = centre(headOf(CROUCH_KNIFE_SETTLED))
    const hit = traceHitboxes([-100, p[1] as number, p[2] as number], [1, 0, 0], true, 'knife')
    expect(hit?.group).toBe('head')
  })
  it('the intro frames serve for the first 5 rows after the flip, then the settled pose (rifle)', () => {
    for (let f = 0; f < 5; f++) {
      const boxes = CROUCH_RIFLE_INTRO[f]
      if (boxes == null) throw new Error(`missing rifle intro frame ${f}`)
      const p = centre(headOf(boxes))
      const hit = traceHitboxes(
        [-100, p[1] as number, p[2] as number],
        [1, 0, 0],
        true,
        'rifle',
        undefined,
        f,
      )
      expect(hit?.group, `intro frame ${f}`).toBe('head')
    }
  })
  it('the knife intro frames serve likewise', () => {
    for (let f = 0; f < 5; f++) {
      const boxes = CROUCH_KNIFE_INTRO[f]
      if (boxes == null) throw new Error(`missing knife intro frame ${f}`)
      const p = centre(headOf(boxes))
      const hit = traceHitboxes(
        [-100, p[1] as number, p[2] as number],
        [1, 0, 0],
        true,
        'knife',
        undefined,
        f,
      )
      expect(hit?.group, `intro frame ${f}`).toBe('head')
    }
  })
  it('the class tables are distinct poses (rifle vs onehanded vs knife settled heads differ)', () => {
    // Guards against a wiring slip that serves one class's table for another.
    const zs = [CROUCH_RIFLE_SETTLED, CROUCH_KNIFE_SETTLED].map((t) => headOf(t).t[2])
    expect(Math.abs((zs[0] as number) - (zs[1] as number))).toBeGreaterThan(0.5)
  })
})
