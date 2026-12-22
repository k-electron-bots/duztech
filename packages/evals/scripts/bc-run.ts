/**
 * Test-only: record bot matches, train a behavior-cloned policy, write weights JSON.
 * Run: pnpm --filter @duztech/server exec tsx ../../packages/evals/scripts/bc-run.ts <out.json> [matches] [ticks] [epochs]
 */
import { writeFileSync } from 'node:fs'
import { recordBotMatch } from '../src/bcrecord'
import { meanLoss, trainBC } from '../src/train'

const [out = 'bc-weights.json', matches = '8', ticks = '20000', epochs = '10'] =
  process.argv.slice(2)
const data = []
for (let i = 0; i < Number(matches); i++)
  data.push(...recordBotMatch({ seed: 100 + i, ticks: Number(ticks), difficulty: 2 }))
const cut = Math.floor(data.length * 0.9)
const { weights, losses } = trainBC(data.slice(0, cut), {
  seed: 1,
  epochs: Number(epochs),
  hidden: [64],
})
console.log(
  JSON.stringify({
    samples: data.length,
    trainLoss: losses,
    heldOutLoss: meanLoss(weights, data.slice(cut)),
  }),
)
writeFileSync(out, JSON.stringify(weights))
