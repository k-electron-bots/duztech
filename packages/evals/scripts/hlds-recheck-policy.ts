/** Reconsume the actual reference observations using the replica's shared policy entry point. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Action } from '../src/client'
import { emptyAction } from '../src/client'
import type { Observation } from '../src/obs'
import { agentSeed, mlpPolicy, type Weights } from '../src/policy'

const [trace, weightPath, envelope] = process.argv.slice(2)
const meta = JSON.parse(readFileSync(envelope, 'utf8'))
const bytes = readFileSync(weightPath)
if (meta.weightsHash !== createHash('sha256').update(bytes).digest('hex'))
  throw Error('weights hash mismatch')
const weights: Weights = JSON.parse(bytes.toString('utf8'))
const seats = meta.seatSeeds.map((seed: number, i: number) => {
  if (seed !== agentSeed(meta.matchSeed, meta.cell, i))
    throw Error(`seed mismatch at seat ${i + 1}`)
  return { policy: mlpPolicy(weights, seed, meta.temperature), step: 0 }
}) as { policy: ReturnType<typeof mlpPolicy>; step: number }[]
const hashes = [createHash('sha256'), createHash('sha256')]
let compared = 0
for (const row of readFileSync(trace, 'utf8').trimEnd().split('\n')) {
  const v = JSON.parse(row) as { tick: number; obs: Observation[]; actions: Action[] | null }
  if (!v.actions) continue
  for (const [i, s] of seats.entries()) {
    const obs = v.obs[i]
    const expected = JSON.stringify(obs.self.alive ? s.policy(obs, s.step++) : emptyAction())
    const actual = JSON.stringify(v.actions[i])
    if (expected !== actual) throw Error(`action divergence tick ${v.tick}, seat ${i + 1}`)
    hashes[0].update(`${expected}\n`)
    hashes[1].update(`${actual}\n`)
    compared++
  }
}
console.log(
  JSON.stringify({ compared, expected: hashes[0].digest('hex'), actual: hashes[1].digest('hex') }),
)
if (!compared) process.exitCode = 1
