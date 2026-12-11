/**
 * bc-v2: weighted behavior cloning over the EXISTING teacher recordings (judge ruling 2026-12-10):
 * seeds 100-105, 15000 ticks, difficulty 2 (the bc-v1 recipe, regenerated deterministically and cached
 * in /tmp/bc-data.json - identical bytes on every run, no new teacher data). bc-v2 stays UNFROZEN until
 * a policy clears the acceptance bar (>=1 gun kill in >=3 of 5 probe seeds, 5-sim-min matches).
 *
 * Modes (judge 2026-12-10 ~8:27 PM, in ruled order):
 *   w       - firefight samples (fire=1 or any enemy present) x W, others x 1.
 *   firewin - samples within +-K decisions of a teacher fire (same recording) x W, others x 1.
 *   aim     - enemy-1 present AND teacher bearing <= A deg (atan2(right, fwd)) x W, others x 1.
 * Losses printed unweighted. Run:
 *   pnpm --filter @duztech/evals exec tsx scripts/bc-train-v2.ts <out.json> [epochs] [W] [mode] [KorA]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { recordBotMatch, type Sample } from '../src/bcrecord'
import { trainBC } from '../src/train'

const CACHE = '/tmp/bc-data.json'
const loadMatches = (): Sample[][] => {
  if (existsSync(CACHE)) return JSON.parse(readFileSync(CACHE, 'utf8')) as Sample[][]
  const matches: Sample[][] = []
  for (let i = 0; i < 6; i++)
    matches.push(recordBotMatch({ seed: 100 + i, ticks: 15000, difficulty: 2 }))
  writeFileSync(CACHE, JSON.stringify(matches))
  return matches
}

const [out = 'bc-v2.json', epochs = '10', wArg = '10', mode = 'w', korA = '10', hidden = '64'] =
  process.argv.slice(2)
const W = Number(wArg)
const K = Number(korA)
const E1_PRESENT = 12
const E2_PRESENT = 21
const E1_FWD = 13
const E1_RIGHT = 14
const isFirefight = (d: Sample): boolean =>
  d.y[4] === 1 || d.x[E1_PRESENT] === 1 || d.x[E2_PRESENT] === 1
const isAimAligned = (d: Sample): boolean =>
  d.x[E1_PRESENT] === 1 && Math.abs((Math.atan2(d.x[E1_RIGHT], d.x[E1_FWD]) * 180) / Math.PI) <= K

const matches = loadMatches()
const weights = new Map<Sample, number>()
for (const m of matches) {
  if (mode === 'firewin') {
    const hot = new Array(m.length).fill(false)
    m.forEach((d, i) => {
      if (d.y[4] === 1)
        for (let j = Math.max(0, i - K); j <= Math.min(m.length - 1, i + K); j++) hot[j] = true
    })
    m.forEach((d, i) => {
      weights.set(d, hot[i] ? W : 1)
    })
  } else if (mode === 'aim') {
    m.forEach((d) => {
      weights.set(d, isAimAligned(d) ? W : 1)
    })
  } else {
    m.forEach((d) => {
      weights.set(d, isFirefight(d) ? W : 1)
    })
  }
}
const data = matches.flat()
const boosted = data.filter((d) => (weights.get(d) ?? 1) > 1).length
const cut = Math.floor(data.length * 0.9)
const t0 = Date.now()
const { weights: w, losses } = trainBC(data.slice(0, cut), {
  seed: 1,
  epochs: Number(epochs),
  hidden: hidden.split(',').map(Number),
  weight: (d) => weights.get(d) ?? 1,
})
const heldOut = data.slice(cut)
const { meanLoss } = await import('../src/train')
w._meta = {
  recipe: `bc-v2 ${mode} W=${W} hidden=${hidden}${mode === 'firewin' ? ` K=${K}` : ''}${mode === 'aim' ? ` A=${K}deg` : ''}`,
  samples: cut,
  boostedShare: boosted / data.length,
  heldOut: meanLoss(w, heldOut),
  losses,
  ms: Date.now() - t0,
}
writeFileSync(out, JSON.stringify(w))
console.log(JSON.stringify(w._meta))
