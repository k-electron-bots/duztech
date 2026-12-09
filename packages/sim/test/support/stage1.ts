import { manifestPair } from './streams'

/**
 * Stage 1 of the scale plan (docs/temperature-streams-spec.md sections 6 and 12): S = 8 seeds x L = 5 levels
 * = 40 cells of the glock/usp duel at msec 10, one client pair per cell.
 *
 * Judge 12-08 rulings folded in:
 * - Seeds 0..7 are declared now and FIXED A PRIORI: never changed after seeing results. Seeds 0 and 1 keep
 *   the committed L0 byte-identity pins (stream-gen bar 4); 12345 stays as the extra pinned L0 case outside
 *   the 8.
 * - Channels NOT built for Stage 1 (listed so no clean Stage 1 result reads as covering them): engagement
 *   order (meaningless while client b is idle; Stage 2, when both clients are active), weapon switch and
 *   reload (both [U] until the path-2 probes land; spec section 12 puts them in Stage 2 anyway).
 * - Rig repeatability: n = 2 on EVERY Stage 1 cell (spec section 11 [J, 12-08]). A cell whose repeat
 *   differs is quarantined, goes to path 2's RNG inventory, and is not compared.
 * - m4a1 auto-fire cells wait for the pinned-draw rig build (spec 12.2); glock/usp semi-auto are fine.
 * - Quiet bar (9D): a cell with fewer than 10 hits OR fewer than 3 hit groups is "quiet", reported
 *   separately, and never counted.
 *
 * Size ruling (judge 12-08): the 80 CSVs total 12.7 MB, over the ~5 MB guard, so ONLY this manifest and the
 * generator are committed; path 2 regenerates the files and verifies them against the bar-3 sha256 check
 * (test/stage1-manifest.test.ts).
 */

export const STAGE1_SEEDS = [0, 1, 2, 3, 4, 5, 6, 7] as const
export const STAGE1_LEVELS = [0, 1, 2, 3, 4] as const
export const STAGE1_MSEC = 10

export const stage1CellId = (seed: number, level: number): string =>
  `p1-glock-v2-s${seed}-l${level}-m10`

export interface Stage1CellRow {
  id: string
  seed: number
  level: number
  msec: number
  a: { sha256: string; rows: number }
  b: { sha256: string; rows: number }
  /** Which side was padded to equal length (spec section 3 + judge 12-08 #955: insertion-only pad). */
  padded: 'a' | 'b' | null
}

export interface Stage1Manifest {
  stage: 1
  generator: string
  scenario: {
    id: 'p1-glock-v2'
    give: { a: 'glock18'; b: 'usp' }
    /** Start positions, yaws, health and armor: the committed p1-glock-v2 duel setup env. */
    env: string
  }
  notBuilt: string[]
  repeatability: string
  cells: Stage1CellRow[]
}

/** The Stage 1 manifest, fully derived from the generator: regenerating it is the bar-3 check. */
export function stage1Manifest(): Stage1Manifest {
  const cells: Stage1CellRow[] = []
  for (const seed of STAGE1_SEEDS)
    for (const level of STAGE1_LEVELS) {
      const spec = { scenario: 'p1-glock-v2' as const, seed, level, msec: STAGE1_MSEC }
      const pair = manifestPair(spec)
      cells.push({
        id: stage1CellId(seed, level),
        seed,
        level,
        msec: STAGE1_MSEC,
        a: { sha256: pair.a.sha256, rows: pair.a.rows },
        b: { sha256: pair.b.sha256, rows: pair.b.rows },
        padded: pair.padded,
      })
    }
  return {
    stage: 1,
    generator: 'streams.ts v2',
    scenario: {
      id: 'p1-glock-v2',
      give: { a: 'glock18', b: 'usp' },
      env: 'duel/manifest.json: the p1-glock setup env the v2 cells reuse (DUZ_POS1 -2499.99,-987.99,-27.9688 yaw 0 hp 100, DUZ_POS2 -1929.99,-987.99,-27.9688 yaw 180 hp 9999, armor 0)',
    },
    notBuilt: ['engagement order', 'weapon switch', 'reload'],
    repeatability: 'n=2 on every cell (judge 12-08, spec section 11)',
    cells,
  }
}
