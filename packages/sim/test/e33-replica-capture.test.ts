import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import boxesData from '../src/maps/arena-boxes.json'
import { type Body, traceShot } from '../src/damage'
import { AMBIENT_SIDE_UP, bakedLight } from '../src/lightbake'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

/**
 * E33(a) replica-side capture (row 1.65, judge assignment 2026-12-10). Replica numbers ONLY: nothing here reads
 * reference light data. Every value derives from the frozen bake constants (lightbake.ts, docs/lighting-spec.md
 * column A, ADR 0004 "frozen constants") and from the pinned pair coordinates (docs/e33-final-pairs.md and the
 * PR #310 table, positions immutable). Set E33_OUT=/path.json to dump the full capture.
 *
 * Sampling model (the pinned definition, docs/adr/0004-fidelity-ledger.md "E33 sampling definition"):
 *   victim probe P = victim feet + (0,0,36); attacker eye E = attacker feet + (0,0,53) (standing only).
 *   victim light = mean over a 3x3 grid at 8u spacing in the plane facing the attacker, centred on P, of the
 *   R_LightPoint model: a straight down-trace from each grid point to the first face, bake value at that face.
 * INFERRED reading of "the plane facing the attacker" (the route-(a) sampler is not in the repo): plane A =
 * the vertical plane whose normal is the horizontal attacker-to-victim direction; plane B = the plane
 * perpendicular to the full 3D sight line. Both are captured so the choice is visible.
 */
type Cat = 'A' | 'B' | 'C' | 'D'
interface E33Pair {
  id: string
  cat: Cat
  att: Vec3
  vic: Vec3
  final: boolean
  human: boolean
}
export const E33_PAIRS: readonly E33Pair[] = [
  { id: '1', cat: 'A', att: [-992, 480, 224], vic: [-1024, 384, 224], final: true, human: true },
  { id: '2', cat: 'A', att: [-1408, -384, -64], vic: [-2560, -128, 48], final: true, human: true },
  { id: '3', cat: 'A', att: [-1088, -832, -4], vic: [-1024, 128, 224], final: false, human: false },
  { id: '4', cat: 'A', att: [-1280, 384, 224], vic: [-2432, 256, 224], final: false, human: false },
  {
    id: '5',
    cat: 'A',
    att: [-2304, -1024, 224],
    vic: [-2560, -512, -64],
    final: false,
    human: false,
  },
  { id: '6', cat: 'A', att: [-1280, -896, 16], vic: [-1024, 256, 224], final: false, human: false },
  {
    id: '7',
    cat: 'B',
    att: [-2560, -384, -64],
    vic: [-2432, -1024, 224],
    final: true,
    human: true,
  },
  { id: '8', cat: 'B', att: [-2560, 896, 224], vic: [-1024, 896, 224], final: false, human: false },
  {
    id: '9',
    cat: 'B',
    att: [-2432, 384, 224],
    vic: [-1792, -1024, 224],
    final: false,
    human: false,
  },
  { id: '10', cat: 'B', att: [-2560, 0, 176], vic: [-1280, -384, -64], final: false, human: false },
  { id: '11', cat: 'B', att: [-2560, 896, 224], vic: [-1536, 768, 224], final: true, human: false },
  { id: '12', cat: 'B', att: [-2304, 256, 224], vic: [-1408, 512, 224], final: true, human: false },
  {
    id: '13',
    cat: 'C',
    att: [-2688, -768, 224],
    vic: [-1664, -512, -64],
    final: false,
    human: false,
  },
  {
    id: '14',
    cat: 'C',
    att: [-2688, -640, 224],
    vic: [-2304, -256, -64],
    final: true,
    human: false,
  },
  { id: '15', cat: 'C', att: [-896, -512, 224], vic: [-2368, -672, 0], final: true, human: true },
  {
    id: '16',
    cat: 'C',
    att: [-2048, -1024, 224],
    vic: [-2049, -528, 0],
    final: false,
    human: false,
  },
  { id: '17', cat: 'C', att: [-1152, -1024, 224], vic: [-2050, -672, 0], final: true, human: true },
  {
    id: '18',
    cat: 'C',
    att: [-896, -896, 224],
    vic: [-2304, -128, -64],
    final: true,
    human: false,
  },
  {
    id: '19',
    cat: 'D',
    att: [-2688, -512, 224],
    vic: [-1152, -256, -64],
    final: true,
    human: false,
  },
  { id: '20', cat: 'D', att: [-1024, -640, -4], vic: [-2560, 0, 176], final: true, human: false },
  {
    id: '21',
    cat: 'D',
    att: [-2688, -512, 224],
    vic: [-1920, 896, 224],
    final: true,
    human: false,
  },
  {
    id: '22',
    cat: 'D',
    att: [-1792, 768, 224],
    vic: [-2688, -896, 224],
    final: true,
    human: false,
  },
  {
    id: '23',
    cat: 'D',
    att: [-2560, -1024, 224],
    vic: [-1024, -704, -4],
    final: true,
    human: false,
  },
  { id: '24', cat: 'D', att: [-2528, 608, 224], vic: [-896, -384, 224], final: true, human: true },
  { id: 'F1', cat: 'A', att: [-1088, -576, -4], vic: [-1344, -912, 32], final: true, human: false },
  {
    id: 'F2',
    cat: 'A',
    att: [-1280, -1024, 224],
    vic: [-2304, -512, 0],
    final: true,
    human: false,
  },
  {
    id: 'F3',
    cat: 'A',
    att: [-1920, -128, -64],
    vic: [-1024, -128, 48],
    final: true,
    human: false,
  },
  { id: 'F4', cat: 'A', att: [-2048, 256, 224], vic: [-2304, 896, 224], final: true, human: false },
  { id: 'F5', cat: 'B', att: [-1664, 896, 224], vic: [-896, -768, 224], final: true, human: false },
  {
    id: 'F6',
    cat: 'B',
    att: [-2176, -1024, 224],
    vic: [-1280, 256, 224],
    final: true,
    human: false,
  },
  { id: 'F7', cat: 'B', att: [-896, -768, 224], vic: [-1792, 768, 224], final: true, human: false },
]

type Box = [number, number, number, number, number, number]
const BOXES = (boxesData as { boxes: number[][] }).boxes.map((b) => b.slice(0, 6) as Box)

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** R_LightPoint model: down-trace from p to the first face. Returns the face point, its normal and the bake value. */
export function downTrace(p: Vec3): { hit: Vec3; n: Vec3; value: number } | 'inside' | null {
  let top = Number.NEGATIVE_INFINITY
  for (const b of BOXES) {
    // xy edges inclusive: pinned pair coordinates sit exactly on box seams (multiples of 16)
    if (p[0] < b[0] || p[0] > b[3] || p[1] < b[1] || p[1] > b[4]) continue
    const strictXY = p[0] > b[0] && p[0] < b[3] && p[1] > b[1] && p[1] < b[4]
    if (strictXY && p[2] > b[2] && p[2] < b[5]) return 'inside'
    if (b[5] <= p[2] && b[5] > top) top = b[5]
  }
  if (top === Number.NEGATIVE_INFINITY) return null
  const hit: Vec3 = [p[0], p[1], top]
  const n: Vec3 = [0, 0, 1]
  return { hit, n, value: bakedLight(hit, n) }
}

const grid3 = (centre: Vec3, right: Vec3, up: Vec3): Vec3[] => {
  const out: Vec3[] = []
  for (const j of [-1, 0, 1])
    for (const i of [-1, 0, 1])
      out.push([
        centre[0] + i * 8 * right[0] + j * 8 * up[0],
        centre[1] + i * 8 * right[1] + j * 8 * up[1],
        centre[2] + i * 8 * right[2] + j * 8 * up[2],
      ])
  return out
}

const sampleGrid = (pts: Vec3[]) => {
  const vals: number[] = []
  let inside = 0
  let none = 0
  for (const p of pts) {
    const r = downTrace(p)
    if (r === 'inside') inside++
    else if (r === null) none++
    else vals.push(r.value)
  }
  const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  return {
    n: vals.length,
    inside,
    none,
    mean,
    min: vals.length ? Math.min(...vals) : null,
    max: vals.length ? Math.max(...vals) : null,
  }
}

/** First box face the ray enters beyond distance t0: the INFERRED "background" candidate for threshold 2. */
function background(o: Vec3, d: Vec3, t0: number) {
  let best: { t: number; n: Vec3 } | null = null
  for (const b of BOXES) {
    let tNear = Number.NEGATIVE_INFINITY
    let tFar = Number.POSITIVE_INFINITY
    let axis = -1
    let sign = 0
    let ok = true
    for (let i = 0; i < 3; i++) {
      const lo = b[i] as number
      const hi = b[i + 3] as number
      const oi = o[i] as number
      const di = d[i] as number
      if (Math.abs(di) < 1e-12) {
        if (oi <= lo || oi >= hi) {
          ok = false
          break
        }
        continue
      }
      let a = (lo - oi) / di
      let c = (hi - oi) / di
      let s = -1
      if (a > c) {
        ;[a, c] = [c, a]
        s = 1
      }
      if (a > tNear) {
        tNear = a
        axis = i
        sign = s
      }
      tFar = Math.min(tFar, c)
    }
    if (!ok || tNear >= tFar || tNear <= t0) continue
    if (!best || tNear < best.t) {
      const n: Vec3 = [0, 0, 0]
      n[axis] = sign
      best = { t: tNear, n }
    }
  }
  if (!best) return null
  const p: Vec3 = [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t]
  return { dist: best.t, n: best.n, value: bakedLight(p, best.n) }
}

const map = loadArena()

export function captureOne(pr: E33Pair) {
  const E: Vec3 = [pr.att[0], pr.att[1], pr.att[2] + 53]
  const P: Vec3 = [pr.vic[0], pr.vic[1], pr.vic[2] + 36]
  const d = sub(P, E)
  const dist = Math.hypot(d[0], d[1], d[2])
  const n = norm(d)
  const hl = Math.hypot(d[0], d[1])
  const h: Vec3 = [d[0] / hl, d[1] / hl, 0]
  const rightA: Vec3 = [-h[1], h[0], 0]
  const nr = Math.hypot(n[0], n[1])
  const rightB: Vec3 = [-n[1] / nr, n[0] / nr, 0]
  const upB = norm([
    rightB[1] * n[2] - rightB[2] * n[1],
    rightB[2] * n[0] - rightB[0] * n[2],
    rightB[0] * n[1] - rightB[1] * n[0],
  ])
  const planeA = sampleGrid(grid3(P, rightA, [0, 0, 1]))
  const planeB = sampleGrid(grid3(P, rightB, upB))
  // single point under the probe (the bare R_LightPoint at P)
  const pt = downTrace(P)
  const under = pt && pt !== 'inside' ? { face: pt.hit, value: pt.value } : pt
  // background candidate: the first face behind the victim along the sight line
  const bg = background(E, n, dist)
  // ground line through the victim's feet, parallel to the screen horizontal (INFERRED camera model)
  const line: (number | null)[] = []
  for (let k = -128; k <= 128; k++) {
    const q: Vec3 = [P[0] + rightA[0] * k * 4, P[1] + rightA[1] * k * 4, P[2]]
    const r = downTrace(q)
    line.push(r === 'inside' || r === null ? null : r.value)
  }
  const vals = line.filter((v): v is number => v !== null)
  const edges: number[] = []
  let prev: number | null = null
  line.forEach((v, k) => {
    if (v === null) return
    if (prev !== null && v !== prev) edges.push((k - 128) * 4)
    prev = v
  })
  // hull check: the replica's shot trace from the eye to the probe and to each grid point
  const yawFace = (Math.atan2(E[1] - pr.vic[1], E[0] - pr.vic[0]) * 180) / Math.PI
  const hull = [yawFace, 0, 45, 90, 200].map((yaw, idx) => {
    const body: Body = {
      id: 2,
      pos: pr.vic,
      ducked: false,
      yaw,
      health: 100,
      armor: 0,
      helmet: false,
      alive: true,
    }
    const shot = (to: Vec3) => {
      const dd = sub(to, E)
      const l = Math.hypot(dd[0], dd[1], dd[2])
      return traceShot(map.world, E, [dd[0] / l, dd[1] / l, dd[2] / l], [body], 1, l + 64)
    }
    const centre = shot(P)
    const gridPts = grid3(P, rightA, [0, 0, 1]).map(shot)
    return {
      yaw: idx === 0 ? `face(${yawFace.toFixed(1)})` : String(yaw),
      centre: {
        kind: centre.kind,
        group: centre.group ?? null,
        dist: Math.round(centre.dist * 100) / 100,
      },
      gridPlayerHits: gridPts.filter((g) => g.kind === 'player').length,
      gridGroups: [...new Set(gridPts.map((g) => (g.kind === 'player' ? g.group : g.kind)))].sort(),
    }
  })
  const noBody = traceShot(map.world, E, n, [], 1, dist + 64)
  return {
    id: pr.id,
    cat: pr.cat,
    final: pr.final,
    human: pr.human,
    att: pr.att,
    vic: pr.vic,
    eye: E,
    probe: P,
    sightDist: Math.round(dist * 100) / 100,
    worldBlocksSight: noBody.kind === 'world' && noBody.dist < dist - 1,
    victimLightPlaneA: planeA,
    victimLightPlaneB: planeB,
    lightUnderProbe: under,
    background: bg
      ? {
          dist: Math.round((bg.dist - dist) * 100) / 100,
          n: bg.n,
          value: bg.value,
          ratio: planeA.mean === null ? null : planeA.mean / bg.value,
        }
      : null,
    groundLine: { samples: vals.length, distinct: [...new Set(vals)], edges },
    hull,
  }
}

const capture = E33_PAIRS.map(captureOne)

// Hitgroup the replica's shot trace returns at the probe when the victim faces the attacker (derived from this capture, frozen).
const FACE_GROUP: Record<string, string> = {
  '1': 'arms',
  '2': 'stomach',
  '3': 'stomach',
  '4': 'stomach',
  '5': 'arms',
  '6': 'stomach',
  '7': 'stomach',
  '8': 'stomach',
  '9': 'stomach',
  '10': 'arms',
  '11': 'stomach',
  '12': 'stomach',
  '13': 'arms',
  '14': 'arms',
  '15': 'arms',
  '16': 'arms',
  '17': 'arms',
  '18': 'arms',
  '19': 'arms',
  '20': 'stomach',
  '21': 'stomach',
  '22': 'stomach',
  '23': 'arms',
  '24': 'stomach',
  F1: 'stomach',
  F2: 'arms',
  F3: 'stomach',
  F4: 'stomach',
  F5: 'stomach',
  F6: 'stomach',
  F7: 'stomach',
}
// Pairs with no face behind the victim along the sight line (the ray leaves the arena boxes).
const NO_BACKGROUND = ['3', '7', '9', '22', '24', 'F5']

describe('E33(a) replica-side capture (frozen bake, no reference data)', () => {
  it('dumps the capture when E33_OUT is set', () => {
    if (process.env.E33_OUT) writeFileSync(process.env.E33_OUT, JSON.stringify(capture, null, 1))
    expect(capture).toHaveLength(31)
    expect(capture.filter((c) => c.final)).toHaveLength(22) // docs/e33-final-pairs.md
  })
  it('victim light: every probe reads the +z ambient, 72 (floor n.toSun = 0 under the horizontal sun), in both plane readings', () => {
    for (const c of capture) {
      expect(c.victimLightPlaneA.mean, c.id).toBe(AMBIENT_SIDE_UP)
      expect(c.victimLightPlaneB.mean, c.id).toBe(AMBIENT_SIDE_UP)
      expect(c.victimLightPlaneA.inside + c.victimLightPlaneB.inside, c.id).toBe(0)
      expect(c.victimLightPlaneA.min, c.id).toBe(c.victimLightPlaneA.max)
      expect(c.lightUnderProbe, c.id).toMatchObject({ value: AMBIENT_SIDE_UP })
    }
  })
  it('ground line through the victim: one value, no shade edge, on all 31 pairs (threshold 4 replica input)', () => {
    for (const c of capture) {
      expect(c.groundLine.distinct, c.id).toEqual([AMBIENT_SIDE_UP])
      expect(c.groundLine.edges, c.id).toEqual([])
    }
  })
  it('background candidate: ambient-lit everywhere except pair 6 (an underside, 95)', () => {
    for (const c of capture) {
      if (NO_BACKGROUND.includes(c.id)) expect(c.background, c.id).toBeNull()
      else expect(c.background?.value, c.id).toBe(c.id === '6' ? 95 : 72)
    }
  })
  it('hull check: the eye-to-probe shot reaches the victim on every pair, world never blocks, group per pair pinned', () => {
    for (const c of capture) {
      expect(c.worldBlocksSight, c.id).toBe(false)
      const face = c.hull[0]
      expect(face?.centre.kind, c.id).toBe('player')
      expect(face?.centre.group, c.id).toBe(FACE_GROUP[c.id])
    }
  })
})
