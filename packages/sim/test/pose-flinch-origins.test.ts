import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { newGaitState, yawBlend } from '../src/gait'
import { poseBoneOrigins } from '../src/pose'

// The grid-derived seq 99 (gut_flinch) bone origins against the rig's DUZBONE2 dump (PR #818/#821 oracle/duel/seq99-pose/
// bones-seq19-seq99.txt, MEASURED: GET_BONE_POSITION on the frozen victim, 4 decimals). Victim origin (-1929.99,-987.99,-27.9688),
// gait yaw 127.44363, aim blends 53/127, gait seq 1, anglesX 0. A priori bar (judge): every bone within 0.01 u at frame 0.
const FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/oracle/duel/seq99-pose/bones-seq19-seq99.txt',
)
// The victim's yaw blend as the source computes it: m_flYaw = 255 - clamp((angles.y - gaityaw)/90*128 + 127), UNtruncated (the pev byte 53 is
// its truncation); the studio setup blends with m_flYaw (player.cpp:9124-9160, 9236; animation.cpp nine-way).
const GAIT_YAW = 127.44363318947407
const B0 = yawBlend({ ...newGaitState(), yaw: GAIT_YAW }, 180)
const FEET = [-1929.99, -987.99, -63.9688]
const FILE100 = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/oracle/duel/flinch-pose/bones-seq19-99-100.txt',
)
const dump = (tag: string, file = FILE): number[][] =>
  readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.startsWith(`DUZBONE2 ${tag} `))
    .map((l) => l.split(' ').slice(3).map(Number))

function maxErr(
  seq: 'flinch' | 'headFlinch' | 'onehanded',
  tag: string,
  file = FILE,
): { max: number; worst: string } {
  const rig = dump(tag, file)
  const sim = poseBoneOrigins(B0, 127, GAIT_YAW, 0, 1, seq)
  let max = 0
  let worst = ''
  for (const r of rig) {
    const s = sim[r[0] as number] as number[]
    const e = Math.hypot(
      (s[0] as number) + (FEET[0] as number) - (r[1] as number),
      (s[1] as number) + (FEET[1] as number) - (r[2] as number),
      (s[2] as number) + (FEET[2] as number) - (r[3] as number),
    )
    if (e > max) {
      max = e
      worst = `bone ${r[0]}`
    }
  }
  return { max, worst }
}

describe('seq 99 / seq 19 bone origins vs the rig dump', () => {
  it('has all 53 bones in the rig dump for each', () => {
    expect(dump('s99 f0.000')).toHaveLength(53)
    expect(dump('s19 f0.000')).toHaveLength(53)
  })
  it('the yaw blend is 53.2532 (float), not the pev byte 53', () => {
    expect(B0).toBeCloseTo(53.2532, 3)
  })
  it('seq 99 frame 0 (flinch grid): every bone within 0.01 u', () => {
    expect(maxErr('flinch', 's99 f0.000').max).toBeLessThan(0.01)
  })
  it('seq 19 (onehanded grid) frame 0: every bone within 0.01 u (same blend rule)', () => {
    expect(maxErr('onehanded', 's19 f0.000').max).toBeLessThan(0.01)
  })
  it('mutant guard: the truncated byte 53 misses the 0.01 bar on both', () => {
    for (const [seq, tag] of [
      ['flinch', 's99 f0.000'],
      ['onehanded', 's19 f0.000'],
    ] as const) {
      const sim = poseBoneOrigins(53, 127, GAIT_YAW, 0, 1, seq)
      const rig = dump(tag)
      const worst = Math.max(
        ...rig.map((r) => {
          const q = sim[r[0] as number] as number[]
          return Math.hypot(
            (q[0] as number) + (FEET[0] as number) - (r[1] as number),
            (q[1] as number) + (FEET[1] as number) - (r[2] as number),
            (q[2] as number) + (FEET[2] as number) - (r[3] as number),
          )
        }),
      )
      expect(worst).toBeGreaterThan(0.02)
    }
  })
  // PR #827 bones-seq19-99-100.txt (MEASURED, same victim pose): seq 100 head_flinch, frames 0 and 76.875 identical to frame 0.
  it('seq 100 head_flinch frame 0 (head flinch grid): all 53 bones within 0.01 u', () => {
    expect(dump('s100 f0.000', FILE100)).toHaveLength(53)
    expect(maxErr('headFlinch', 's100 f0.000', FILE100).max).toBeLessThan(0.01)
  })
  it('seq 100 frame 76.875 is the same pose (the grid is frame 0 only): within 0.01 u', () => {
    expect(maxErr('headFlinch', 's100 f76.875', FILE100).max).toBeLessThan(0.01)
  })
  it('mutant guard: the seq 99 grid misses seq 100 by more than 1 u', () => {
    expect(maxErr('flinch', 's100 f0.000', FILE100).max).toBeGreaterThan(1)
  })
})
