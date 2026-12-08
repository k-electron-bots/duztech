import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newGun, tickGun } from '../src/gun'

/**
 * View punch decay against the rig, per tick (ledger rows 1.307 and 1.301).
 *
 * Source: PM_DropPunchAngle (pm_shared.cpp:3005-3017): len = |punch| (whole vector), len -= (10 + len*0.5) * frametime, clamp at 0,
 * rescale the vector. Called from PM_CheckParameters (:3050).
 * MEASURED (rig kb-flip cells, 10 ms rows, n=2): every consecutive row pair with no shot between them (clip unchanged) and a
 * live punch, 6 cells (kb-z1, kb-z4, kb-z01, kb-burst, runs r1 and r2 where used). Only punchx and punchy are logged, so the z coupling is NOT measured here; it is covered by the [R] law test
 * below, from the source expression. The rig punchx is negative up, the sim punchPitch is positive up (game.ts:1093).
 * Not covered: the frametime a player decays with when other players use a different msec (row 1.301), no fixture yet.
 */
const DIR = new URL('./fixtures/oracle/duel/kb-flip/', import.meta.url)
const CELLS = ['kb-z1-r1', 'kb-z4-r1', 'kb-z01-r1', 'kb-burst-r1', 'kb-z4-r2', 'kb-burst-r2']

type Row = { ent: number; msec: number; px: number; py: number; clip: number }
function rows(cell: string): Row[] {
  const lines = readFileSync(new URL(`${cell}.out1.csv`, DIR), 'utf8')
    .trim()
    .split('\n')
  const head = lines[0].split(',')
  const ix = (n: string) => head.indexOf(n)
  return lines.slice(1).map((l) => {
    const c = l.split(',')
    return {
      ent: Number(c[ix('ent')]),
      msec: Number(c[ix('msec')]),
      px: Number(c[ix('punchx')]),
      py: Number(c[ix('punchy')]),
      clip: Number(c[ix('clip')]),
    }
  })
}

/** Reference law with an explicit frametime in seconds, written from the source, not from gun.ts. */
function drop(p: [number, number, number], dt: number): [number, number, number] {
  const len = Math.hypot(p[0], p[1], p[2])
  if (len === 0) return p
  const k = Math.max(len - (10 + len * 0.5) * dt, 0) / len
  return [p[0] * k, p[1] * k, p[2] * k]
}

describe('punch decay replays the rig per tick (rows 1.307, MEASURED x and y)', () => {
  for (const cell of CELLS) {
    it(`${cell}: one tickGun step matches the next rig row`, () => {
      const r = rows(cell)
      let n = 0
      let worst = 0
      for (let i = 0; i + 1 < r.length; i++) {
        const a = r[i]
        const b = r[i + 1]
        if (a.ent !== b.ent || a.clip !== b.clip || b.msec !== 10) continue
        if (Math.hypot(a.px, a.py) < 0.3) continue
        const g = newGun('awp')
        g.punchPitch = -a.px
        g.punchYaw = a.py
        tickGun(g, 1000)
        worst = Math.max(worst, Math.abs(-g.punchPitch - b.px), Math.abs(g.punchYaw - b.py))
        n++
      }
      expect(n).toBeGreaterThan(20)
      expect(worst).toBeLessThan(2e-4) // rig CSV prints 4 decimals; observed worst 1e-4
    })
  }
})

describe('whole-vector law with a z component ([R], pm_shared.cpp:3009-3016, not measured)', () => {
  it('z changes the x decay: pitch and yaw scale by the same factor as roll, from the vector norm', () => {
    const g = newGun('awp')
    g.punchPitch = 3
    g.punchYaw = 1
    g.punchRoll = 8
    const want = drop([3, 1, 8], 0.01)
    tickGun(g, 1000)
    expect(g.punchPitch).toBeCloseTo(want[0], 9)
    expect(g.punchYaw).toBeCloseTo(want[1], 9)
    expect(g.punchRoll).toBeCloseTo(want[2], 9)
    // the x decay differs from the z-free vector (3,1,0): that is the coupling
    expect(want[0] / 3).not.toBeCloseTo(drop([3, 1, 0], 0.01)[0] / 3, 4)
  })
  it('clamps at zero and keeps the direction', () => {
    const g = newGun('awp')
    g.punchPitch = 0.05
    g.punchRoll = 0.05
    tickGun(g, 1000)
    expect([g.punchPitch, g.punchRoll]).toEqual([0, 0])
  })
})
