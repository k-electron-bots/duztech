import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { poseBoxes, TRACE_HITBOX_EPSILON, traceLive } from '../src/pose'

// Gate A in TS: the 41 melee-stab-linepath LINE cells against the live pose function. Mirrors
// tools/mdl/live_pose_gate.py (same eye, same gait = view yaw - 10.55 hack for the rig bot, b0/b1 level
// aim 113/127). Expected frac/hg come from the trace.txt fixtures, never re-typed.
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures/oracle/melee-stab-linepath')
const GROUP: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 }
describe('live pose, gate A (line cells)', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.trace.txt'))
  const cells = files.flatMap((f) => {
    const n = f.replace('.trace.txt', '')
    const m = n.match(/^(stab|unp|ext-y180|y180)-d(\d+)-p(-?\d+)$/)
    const line = readFileSync(resolve(DIR, f), 'utf8').match(/DUZKNIFE Stab LINE frac=([\d.]+) hg=(\d+)/)
    return m && line ? [{ n, kind: m[1] as string, d: Number(m[2]), p: Number(m[3]), frac: Number(line[1]), hg: Number(line[2]) }] : []
  })
  it('finds the 41 cells', () => expect(cells.length).toBe(41))
  for (const c of cells) {
    it(c.n, () => {
      const yaw = c.kind.includes('y180') ? 180 : 0
      const boxes = poseBoxes(113, 127, yaw - 10.55, 0)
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
