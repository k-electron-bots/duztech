import { writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { generateNav } from '../src/nav'

// Offline generator: NAV_GEN=1 pnpm --filter @duztech/sim exec vitest run test/nav-gen.test.ts (about a minute).
// Rewrites src/maps/arena-nav.json from the arena collision data and the real movement code.
it.skipIf(!process.env.NAV_GEN)(
  'regenerates arena-nav.json',
  () => {
    const data = generateNav(loadArena())
    writeFileSync(
      new URL('../src/maps/arena-nav.json', import.meta.url),
      JSON.stringify({ packed: JSON.stringify(data) }),
    )
    // The JSON stays one packed string so the formatter keeps the file under its size limit.
  },
  600000,
)
