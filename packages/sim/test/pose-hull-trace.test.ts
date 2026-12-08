import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type PoseBox, poseBoxes, traceLiveHull } from '../src/pose'

// The engine hull rule for client line traces (src/pose.ts traceLiveHull; engine SV_HullForStudioModel + R_StudioHull +
// SV_RecursiveHullCheck): half-extent 0.5 world cube push-out per plane, DIST_EPSILON crosspoint, nearest hull wins.
// It replaces the fitted 0.8 bone-space epsilon (judge: target = source-derived box edge, not an epsilon).

// Rig ray scan at s1 row 1492 (path 2, PR #818 rayscan-s1-row1492-r1.txt, MEASURED, step 0.005): victim seq 19 at
// b0 53 / b1 127, gait yaw 127.44363, origin (-1929.99,-987.99,-27.9688); ray from the gun at (-2499.99,-991.8438,-10.9688)
// aimed at x -1930.8259, y = victim y + off, z -9.2224. Right arm 9.000-9.520, head 9.525-10.305, right arm 10.310-10.355,
// miss from 10.360.
const RIG_EDGES = { armToHead: 9.525, headToArm: 10.31, armToMiss: 10.36 }
const FEET = [-1929.99, -987.99, -63.9688]
const SRC = [-2499.99, -991.8438, -10.9688]

function scan(
  boxes: PoseBox[],
  size?: number,
): { armToHead: number; headToArm: number; armToMiss: number } {
  const edges: Record<string, number> = {}
  let prev = ''
  const o = SRC.map((v, i) => v - (FEET[i] as number))
  for (let k = 0; k <= 320; k++) {
    const off = 9.0 + k * 0.005
    const tgt = [-1930.8259, -987.99 + off, -9.2224]
    const d0 = tgt.map((v, i) => v - (SRC[i] as number))
    const n = Math.hypot(d0[0] as number, d0[1] as number, d0[2] as number)
    const r = traceLiveHull(
      boxes,
      o,
      d0.map((v) => v / n),
      size,
    )
    const g = r ? (r.group === 1 ? 'head' : r.group === 5 ? 'arm' : `g${r.group}`) : 'miss'
    if (prev === 'arm' && g === 'head' && edges.armToHead === undefined) edges.armToHead = off
    if (prev === 'head' && g === 'arm') edges.headToArm = off
    if (prev === 'arm' && g === 'miss') edges.armToMiss = off
    prev = g
  }
  return edges as { armToHead: number; headToArm: number; armToMiss: number }
}

describe('hull trace at the s1 row 1492 scan', () => {
  const boxes = poseBoxes(53.2532, 127, 127.44363318947407, 0, 1, 'onehanded', 0)
  it('the model pose (float yaw blend 53.2532) puts every edge within 0.01 u of the rig brackets (bar 0.02), no fitted offset', () => {
    const e = scan(boxes)
    expect(Math.abs(e.armToHead - RIG_EDGES.armToHead)).toBeLessThanOrEqual(0.01)
    expect(Math.abs(e.headToArm - RIG_EDGES.headToArm)).toBeLessThanOrEqual(0.01)
    expect(Math.abs(e.armToMiss - RIG_EDGES.armToMiss)).toBeLessThanOrEqual(0.01)
  })
  it('the uniform 0.8 bone-space inflation it replaces puts the head edge past the rig sliver (control)', () => {
    // a 0.8 inflation (old rule) hits the head at the rig ray offset 10.3367; the hull rule does not
    const e = scan(boxes)
    expect(e.headToArm).toBeLessThan(10.3367)
  })
  it('mutant guard: no push-out (size 0) misses the whole scan band', () => {
    const e = scan(boxes, 0)
    expect(e.armToMiss).toBeLessThan(RIG_EDGES.armToMiss - 0.3)
  })
})

describe('hull trace over the 41 melee-stab-linepath cells (same gate as pose-gate-a)', () => {
  const DIR = resolve(
    dirname(fileURLToPath(import.meta.url)),
    'fixtures/oracle/melee-stab-linepath',
  )
  const files = readdirSync(DIR).filter((f) => f.endsWith('.trace.txt'))
  const cells = files.flatMap((f) => {
    const n = f.replace('.trace.txt', '')
    const m = n.match(/^(stab|unp|ext-y180|y180)-d(\d+)-p(-?\d+)$/)
    const line = readFileSync(resolve(DIR, f), 'utf8').match(
      /DUZKNIFE Stab LINE frac=([\d.]+) hg=(\d+)/,
    )
    return m && line
      ? [
          {
            n,
            kind: m[1] as string,
            d: Number(m[2]),
            p: Number(m[3]),
            frac: Number(line[1]),
            hg: Number(line[2]),
          },
        ]
      : []
  })
  let hgOk = 0
  const worst: number[] = []
  for (const c of cells) {
    const yaw = c.kind.includes('y180') ? 180 : 0
    const h = -10.437
    const dif = ((((yaw - h + 180) % 360) + 360) % 360) - 180
    const gait = dif > 120 ? h - 180 : dif < -120 ? h + 180 : h
    const boxes = poseBoxes(113, 127, gait, 0)
    const pr = (c.p * Math.PI) / 180
    const dv = [Math.cos(pr), 0, -Math.sin(pr)]
    const r = traceLiveHull(boxes, [-c.d, 0, 53.0], dv, undefined, 32)
    const frac = r && r.t > 0 ? r.t / 32 : 1
    const hg = r ? r.group : 0
    if (hg === c.hg) hgOk++
    worst.push(Math.abs(frac - c.frac))
  }
  it('hit group equals the rig on every cell, frac within 0.04', () => {
    expect(cells.length).toBe(41)
    expect(hgOk).toBe(41)
    expect(Math.max(...worst)).toBeLessThan(0.04)
  })
})
