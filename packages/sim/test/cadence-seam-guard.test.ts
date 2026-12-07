import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stepCadence, spawnCadence, frameTime } from '../src/botcadence'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { botMemOf, botThink } from '../src/bot'

const SRC = join(__dirname, '..', 'src')
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') || p.endsWith('.tsx') ? [p] : []
  })
}
/** Source files (every subdirectory) that import the seam module, reach into test/, or name the seam's exports, aliased or not. */
export function seamLeaks(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([f]) => !f.endsWith('botcadence.ts'))
    .filter(([, t]) =>
      /cadence-seam|test\/support|cadenceEveryFrame|cadenceFirstFrameDue|cadenceReset|cadenceSwitches|edgeBrakeOff/.test(
        t,
      ),
    )
    .map(([f]) => f)
}
describe('the cadence test seam stays out of production code', () => {
  it('no src file (any subdirectory) imports the seam module or names its exports', () => {
    const files: Record<string, string> = {}
    for (const f of walk(SRC)) files[f] = readFileSync(f, 'utf8')
    expect(Object.keys(files).length).toBeGreaterThan(50)
    expect(seamLeaks(files)).toEqual([])
  })
  it('mutant: the check goes red on an aliased import, a nested file and a direct switch write', () => {
    expect(
      seamLeaks({
        'src/a/b/x.ts':
          "import { cadenceEveryFrame as f } from '../../../test/support/cadence-seam'",
      }),
    ).toHaveLength(1)
    expect(seamLeaks({ 'src/y.ts': 'cadenceSwitches.everyFrame = true' })).toHaveLength(1)
    expect(
      seamLeaks({ 'src/y.ts': "import { edgeBrakeOff } from './x'; edgeBrakeOff()" }),
    ).toHaveLength(1)
    expect(seamLeaks({ 'src/botcadence.ts': 'cadenceSwitches.everyFrame' })).toHaveLength(0)
  })
  it('seam-off headline: a fresh module state steps the real cadence (Upkeep every 4 frames, full every 12)', () => {
    const c = spawnCadence(frameTime(1000))
    const up: number[] = []
    const full: number[] = []
    for (let t = 1000; t < 1130; t++) {
      const s = stepCadence(c, frameTime(t))
      if (s.upkeep) up.push(t)
      if (s.full) full.push(t)
    }
    expect(
      up
        .slice(1)
        .map((t, i) => t - up[i])
        .every((d) => d === 4),
    ).toBe(true)
    expect(
      full
        .slice(1)
        .map((t, i) => t - full[i])
        .every((d) => d === 12),
    ).toBe(true)
    expect(up.length).toBeGreaterThan(25)
  })
  it('seam-off headline through botThink: a fresh Game with no setup runs a full think only every 12 ticks', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    const rng = new Rng(1)
    let last = botMemOf(a)?.cad?.nextFull
    const fullAt: number[] = []
    for (let i = 0; i < 80; i++) {
      botThink(g, a, rng, 0.5)
      const nf = botMemOf(a)?.cad?.nextFull
      if (nf !== last && i > 0) fullAt.push(g.tick)
      last = nf
      g.step()
    }
    expect(fullAt.length).toBeGreaterThanOrEqual(5)
    for (let i = 1; i < fullAt.length; i++) expect(fullAt[i] - fullAt[i - 1]).toBe(12)
  })
})
