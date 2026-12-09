import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { STAGE1_LEVELS, STAGE1_SEEDS, stage1CellId, stage1Manifest } from './support/stage1'
import { streamPairRows } from './support/streams'

// Stage 1 manifest (docs/temperature-streams-spec.md sections 6, 12; judge 12-08). The 80 CSVs total 12.7 MB,
// over the ~5 MB size guard, so only the manifest and the generator are committed; path 2 regenerates the
// files and verifies them against this bar-3 check. Regenerate the committed manifest with STAGE1_REGEN=1
// (the diff is the review; the seeds are fixed a priori and never change after results).
const MANIFEST_URL = new URL('./fixtures/streams/stage1/manifest.json', import.meta.url)

describe('stage 1 manifest (spec sections 6, 12; judge 12-08)', () => {
  it('bar 3: regenerating the 40 cells reproduces the committed manifest exactly', () => {
    const regen = stage1Manifest()
    if (process.env.STAGE1_REGEN) {
      writeFileSync(MANIFEST_URL, `${JSON.stringify(regen, null, 1)}\n`)
    }
    const committed = JSON.parse(readFileSync(MANIFEST_URL, 'utf8')) as unknown
    expect(regen).toEqual(committed)
  })

  it('the grid is the fixed one: 8 seeds x 5 levels, ids carry the seed (12.3 headerless ruling)', () => {
    const m = stage1Manifest()
    expect(m.cells.length).toBe(40)
    expect([...STAGE1_SEEDS]).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect([...STAGE1_LEVELS]).toEqual([0, 1, 2, 3, 4])
    for (const c of m.cells) expect(c.id).toBe(stage1CellId(c.seed, c.level))
    // The not-built list is in the manifest so no clean Stage 1 result reads as covering those channels.
    expect(m.notBuilt).toEqual(['engagement order', 'weapon switch', 'reload'])
    expect(m.repeatability).toContain('n=2 on every cell')
  })

  it('L0 pairs are equal-length with no pad; seeds 0 and 1 keep the L0 scripted byte counts', () => {
    for (const seed of [0, 1]) {
      const { a, b, padded } = streamPairRows({
        scenario: 'p1-glock-v2',
        seed,
        level: 0,
        msec: 10,
      })
      expect(padded).toBeNull()
      expect(a.length).toBe(b.length)
      expect(a.length).toBe(2684) // the committed scripted duel row count at msec 10
    }
  })
})
