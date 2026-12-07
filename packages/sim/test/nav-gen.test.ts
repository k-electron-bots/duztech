import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { generateNav } from '../src/nav'
import { navFootprint, parseOracleNav } from '../src/oraclenav'

// Row 1.228 (judge-ruled): the graph is generated against the oracle's own .nav — nodes
// live only inside its area footprints, and links only where it connects the areas the
// endpoints map to. The footprint is parsed by code from the committed fixture.
const footprint = navFootprint(
  parseOracleNav(
    readFileSync(new URL('./fixtures/oracle/nav-hiding-spots/aim_duztec.nav', import.meta.url)),
  ),
)

// Offline generator: NAV_GEN=1 pnpm --filter @duztech/sim exec vitest run test/nav-gen.test.ts (about a minute).
// Rewrites src/maps/arena-nav.json from the arena collision data and the real movement code.
it.skipIf(!process.env.NAV_GEN)(
  'regenerates arena-nav.json',
  () => {
    const data = generateNav(loadArena(), footprint)
    writeFileSync(
      new URL('../src/maps/arena-nav.json', import.meta.url),
      `${JSON.stringify({ packed: JSON.stringify(data) }, null, 2)}\n`, // already in the formatter's layout, so a format run changes nothing
    )
    // The JSON stays one packed string so the formatter keeps the file under its size limit.
  },
  600000,
)

// Verifier (scripts/check-local.sh runs it): the committed graph must be exactly what the generator makes today from the
// collision data and movement code. Edit the generator or the movement code without regenerating and this fails.
it.skipIf(!process.env.NAV_VERIFY)(
  'arena-nav.json is what the generator produces now',
  () => {
    const fresh = JSON.stringify(generateNav(loadArena(), footprint))
    const committed = (
      JSON.parse(readFileSync(new URL('../src/maps/arena-nav.json', import.meta.url), 'utf8')) as {
        packed: string
      }
    ).packed
    expect(fresh === committed).toBe(true)
  },
  600000,
)
