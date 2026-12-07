import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// The cadence test seam is test-only: no src file other than botcadence.ts may reference it.
it('production code never references the cadence seam', () => {
  const dir = join(__dirname, '..', 'src')
  const bad = readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && f !== 'botcadence.ts')
    .filter((f) => /cadenceEveryFrame|cadenceReset/.test(readFileSync(join(dir, f), 'utf8')))
  expect(bad).toEqual([])
})
