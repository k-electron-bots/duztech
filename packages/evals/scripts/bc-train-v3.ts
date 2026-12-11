/**
 * bc-v3 reproducer: PLAIN UNWEIGHTED behavior cloning over the frozen teacher recordings
 * (judge step 4, 2026-12-11): recordBotMatch seeds 100-105, 15000 ticks, difficulty 2,
 * observations through the current v4 builder (FEATURES 56), 90/10 split, trainBC seed 1.
 * No weighting: this calls trainBC without a weight hook, matching how the frozen artifact
 * was produced (the historical bc-train-v2.ts run at W=1, where the optional hook was a
 * mathematical no-op; the frozen file's _meta.recipe label is historical and documented in
 * docs/evals/bc-policy-v3.md).
 *
 * Recordings REGENERATE deterministically by default. --cache PATH opts into a versioned
 * cache and REFUSES stale bytes: the cache must carry its recipe (seeds, ticks, difficulty,
 * feature width) and every sample must match the current FEATURES width.
 *
 * After training, the script compares the result against the frozen artifact
 * (packages/evals/weights/bc-v3.json): version, obsVersion, layers, and the deterministic
 * _meta fields (samples, boostedShare, heldOut, losses) must match exactly; _meta.ms (wall
 * clock) and _meta.recipe (historical label) are excluded and reported separately. The
 * frozen distributable hash (SHA-256 over the biome-formatted file bytes) is NOT part of
 * this comparison - it is recorded in docs/evals/bc-policy-v3.md and pinned by
 * packages/evals/test/bc-v3-artifact.test.ts.
 *
 * Run from the repo root:
 *   pnpm --filter @duztech/evals exec tsx scripts/bc-train-v3.ts <out.json> [epochs] [hidden] [--cache PATH] [--write-cache PATH]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { recordBotMatch, type Sample } from '../src/bcrecord'
import { FEATURES } from '../src/policy'
import { meanLoss, trainBC } from '../src/train'

const RECIPE = { seeds: [100, 101, 102, 103, 104, 105], ticks: 15000, difficulty: 2 } as const

const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}
const [out = 'bc-v3.json', epochs = '10', hidden = '64,64'] = process.argv
  .slice(2)
  .filter((a, i, all) => !a.startsWith('--') && all[i - 1]?.startsWith('--') !== true)

const validate = (matches: Sample[][]): void => {
  for (const m of matches)
    for (const s of m)
      if (s.x.length !== FEATURES)
        throw new Error(
          `cache/sample width ${s.x.length} != current FEATURES ${FEATURES} - stale or foreign cache, regenerate`,
        )
}

const loadMatches = (): Sample[][] => {
  const cachePath = flag('--cache')
  if (cachePath) {
    const c = JSON.parse(readFileSync(cachePath, 'utf8')) as {
      recipe?: { seeds?: number[]; ticks?: number; difficulty?: number; features?: number }
      matches?: Sample[][]
    }
    if (
      !c.recipe ||
      JSON.stringify(c.recipe.seeds) !== JSON.stringify(RECIPE.seeds) ||
      c.recipe.ticks !== RECIPE.ticks ||
      c.recipe.difficulty !== RECIPE.difficulty ||
      c.recipe.features !== FEATURES ||
      !Array.isArray(c.matches)
    )
      throw new Error(
        `cache ${cachePath} failed recipe validation (expected ${JSON.stringify({ ...RECIPE, features: FEATURES })})`,
      )
    validate(c.matches)
    return c.matches
  }
  const matches: Sample[][] = []
  for (const seed of RECIPE.seeds)
    matches.push(recordBotMatch({ seed, ticks: RECIPE.ticks, difficulty: RECIPE.difficulty }))
  validate(matches)
  const writePath = flag('--write-cache')
  if (writePath)
    writeFileSync(writePath, JSON.stringify({ recipe: { ...RECIPE, features: FEATURES }, matches }))
  return matches
}

const matches = loadMatches()
const data = matches.flat()
const cut = Math.floor(data.length * 0.9)
const t0 = Date.now()
const { weights: w, losses } = trainBC(data.slice(0, cut), {
  seed: 1,
  epochs: Number(epochs),
  hidden: hidden.split(',').map(Number),
})
const heldOut = data.slice(cut)
w._meta = {
  recipe: 'bc-v3 plain unweighted',
  samples: cut,
  boostedShare: 0,
  heldOut: meanLoss(w, heldOut),
  losses,
  ms: Date.now() - t0,
}
writeFileSync(out, JSON.stringify(w))
console.log(JSON.stringify(w._meta))

const frozenPath = new URL('../weights/bc-v3.json', import.meta.url)
if (existsSync(frozenPath)) {
  const frozen = JSON.parse(readFileSync(frozenPath, 'utf8')) as typeof w
  const diffs: string[] = []
  if (frozen.version !== w.version) diffs.push('version')
  if (frozen.obsVersion !== w.obsVersion) diffs.push('obsVersion')
  if (JSON.stringify(frozen.layers) !== JSON.stringify(w.layers)) diffs.push('layers')
  for (const k of ['samples', 'boostedShare', 'heldOut', 'losses'] as const)
    if (JSON.stringify(frozen._meta?.[k]) !== JSON.stringify(w._meta?.[k])) diffs.push(`_meta.${k}`)
  console.log(
    JSON.stringify({
      deterministicComparison: {
        frozen: 'packages/evals/weights/bc-v3.json',
        excluded: ['_meta.ms (wall clock)', '_meta.recipe (historical label)'],
        match: diffs.length === 0,
        diffs,
      },
    }),
  )
  if (diffs.length) process.exit(1)
}
