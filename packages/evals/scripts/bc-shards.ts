/**
 * Test-only, shard-based behavior cloning, so volume is not limited by one call's wall time.
 *   record <dir> <seedFrom> <seedTo> <ticks> <noise> [noiseLen]   one JSON shard per seed (noise 0 = clean bots)
 *   train  <out.json> <epochs> <dir> [init.json] [hidden]          train on every shard in dir; init continues a run
 * Run from apps/server: tsx ../../packages/evals/scripts/bc-shards.ts ...
 * The last shard (highest seed) is held out for the reported held-out loss.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import {
  type Sample,
  avoidDropMotionName,
  avoidDropMotionRule,
  avoidDropName,
  avoidDropRule,
  recordBotMatch,
} from '../src/bcrecord'
import type { Weights } from '../src/policy'
import { meanLoss, trainBC } from '../src/train'

const [cmd, ...a] = process.argv.slice(2)
if (cmd === 'record') {
  const [dir = '/tmp/shards', from = '1', to = '1', ticks = '15000', noise = '0', len = '30'] = a
  mkdirSync(dir, { recursive: true })
  for (let seed = Number(from); seed <= Number(to); seed++) {
    const t0 = Date.now()
    const d = recordBotMatch({
      seed: 100 + seed,
      ticks: Number(ticks),
      difficulty: 2,
      noise: Number(noise),
      noiseLen: Number(len),
    })
    writeFileSync(`${dir}/s${String(seed).padStart(4, '0')}.json`, JSON.stringify(d))
    const hz = d.filter((s) => (s.w ?? 1) > 1).length
    console.log(JSON.stringify({ seed, samples: d.length, hazardSamples: hz, ms: Date.now() - t0 }))
  }
} else if (cmd === 'train') {
  const [out = 'bc.json', epochs = '10', dir = '/tmp/shards', init, hidden = '64'] = a
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
  // Optional reweighting at train time: HAZ_DROP (any drop scalar threshold) and HAZ_W (weight), water always counts.
  const hd = process.env.HAZ_DROP ? Number(process.env.HAZ_DROP) : null
  const hw = Number(process.env.HAZ_W ?? '4')
  const rew = (d: Sample[]): Sample[] =>
    hd === null
      ? d
      : d.map((s) => {
          const [sw = 0, aw = 0, ...dr] = s.x.slice(-6)
          return sw > 0 || aw > 0 || Math.max(...dr) > hd ? { ...s, w: hw } : { x: s.x, y: s.y }
        })
  // AVOID_DROP: relabel samples with aheadDrop >= value to "stop and turn away" (see bcrecord.ts avoidDropRule).
  const ad = process.env.AVOID_DROP ? Number(process.env.AVOID_DROP) : null
  const motion = process.env.AVOID_MODE === 'motion'
  const rule = ad === null ? null : motion ? avoidDropMotionRule(ad) : avoidDropRule(ad)
  const relabel = (d: Sample[]): Sample[] =>
    rule ? d.map((s) => ({ ...s, y: rule(s.x, s.y) })) : d
  const load = (f: string) =>
    relabel(rew(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Sample[]))
  const held = load(files[files.length - 1] as string)
  const data = files.slice(0, -1).flatMap(load)
  const { weights, losses } = trainBC(data, {
    seed: 1,
    epochs: Number(epochs),
    hidden: [Number(hidden)],
    init: init ? (JSON.parse(readFileSync(init, 'utf8')) as Weights) : undefined,
  })
  console.log(
    JSON.stringify({
      shards: files.length,
      samples: data.length,
      lossFirst: losses[0],
      lossLast: losses[losses.length - 1],
      heldOutLoss: meanLoss(weights, held),
    }),
  )
  if (ad !== null)
    weights.train = { labelRule: motion ? avoidDropMotionName(ad) : avoidDropName(ad) }
  writeFileSync(out, JSON.stringify(weights))
} else {
  console.log('usage: record|train, see the file header')
}
