import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { poseBoxes, poseBoxesUncached, TRACE_HITBOX_EPSILON, traceLive } from '../src/pose'

// Gate A in TS: the 41 melee-stab-linepath LINE cells against the live pose function. Mirrors
// tools/mdl/live_pose_gate.py (same eye, gait = the pin-teleport recipe (h = -10.437, flip past 120), b0/b1 level
// aim 113/127). Expected frac/hg come from the trace.txt fixtures, never re-typed.
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/oracle/melee-stab-linepath')
const GROUP: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 }
describe('live pose, gate A (line cells)', () => {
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
  it('finds the 41 cells', () => expect(cells.length).toBe(41))
  for (const c of cells) {
    it(c.n, () => {
      const yaw = c.kind.includes('y180') ? 180 : 0
      // pin-teleport recipe (Main 12-06): the rig pin teleports the origin so the MOVING branch runs once,
      // heading h = -10.437 (pre-restart); gait = h, flipped by 180 when the view is > 120 off it.
      const h = -10.437
      const dif = ((((yaw - h + 180) % 360) + 360) % 360) - 180
      const gait = dif > 120 ? h - 180 : dif < -120 ? h + 180 : h
      const boxes = poseBoxes(113, 127, gait, 0)
      const pr = (c.p * Math.PI) / 180
      const d = [Math.cos(pr) * 32, 0, -Math.sin(pr) * 32]
      const eye = [-c.d, 0, 53.0] // attacker eye in the victim feet frame (origin + 17, origin = feet + 36)
      const r = traceLive(boxes, eye, d, TRACE_HITBOX_EPSILON, 1)
      // t = 0: the eye starts inside a box (startsolid) -> the binary logs frac 1.0 with the entity's hitgroup
      const frac = r && r.t > 0 ? r.t : 1
      const hg = r ? (GROUP[r.group] ?? 0) : 0
      expect(hg).toBe(c.hg)
      expect(Math.abs(frac - c.frac)).toBeLessThan(0.04)
    })
  }
})

describe('live pose, per-class grid', () => {
  it('rifle class selects RIFLE_GRID: same hitbox set, different arm boxes than onehanded', () => {
    const a = poseBoxes(113, 127, 0, 0, 1, 'onehanded')
    const b = poseBoxes(113, 127, 0, 0, 1, 'rifle')
    expect(b.length).toBe(a.length)
    const arm = (bx: typeof a) =>
      bx.filter((x) => x.group === 4 || x.group === 5).map((x) => x.t.join(','))
    expect(arm(b)).not.toEqual(arm(a))
    // torso/legs come from the gait and the shared spine chain below the aim switch: head box still near z 68.7
    const headZ = (bx: typeof a) => bx.find((x) => x.group === 1)?.t[2] ?? Number.NaN
    expect(Math.abs(headZ(b) - headZ(a))).toBeLessThan(3)
  })
})

describe('poseBoxes cache determinism', () => {
  it('cached equals uncached over a seeded stream of gait/aim states (both classes, all gait seqs)', () => {
    let x = 12345
    const rnd = () => {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0
      return x / 2 ** 32
    }
    for (let i = 0; i < 400; i++) {
      const b0 = Math.floor(rnd() * 256)
      const b1 = Math.floor(rnd() * 256)
      const yaw = rnd() * 720 - 360
      const ax = rnd() * 40 - 20
      const seq = 1 + Math.floor(rnd() * 5)
      const cls = rnd() < 0.5 ? 'onehanded' : 'rifle'
      // call the cache twice so a stale or aliased entry would show
      poseBoxes(b0, b1, yaw + 1, ax, seq, cls)
      expect(poseBoxes(b0, b1, yaw, ax, seq, cls)).toEqual(
        poseBoxesUncached(b0, b1, yaw, ax, seq, cls),
      )
    }
  })
})
