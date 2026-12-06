/**
 * Replica-only dry run: one match per seed in lockstep, even seats (T) play weights A, odd seats (CT) weights B.
 * Writes one aggregate per seed. Run: tsx dry-run.ts <A.json|random|fuzz> <B.json|random> <outDir> <seedFrom> <seedTo> [ticks]
 *
 * Reproduce (from apps/server): bc-run.ts /tmp/bc.json 6 15000 10, then
 *   dry-run.ts /tmp/bc.json random /tmp/dry 1 2 30000 && dry-report.ts /tmp/dry
 * gives rounds and self deaths. random-vs-random ends no round: the replica has no round timer (a round ends only
 * when a team is eliminated), so the logger reports the unfinished round as openRoundTicks instead.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { loadArena } from '@duztech/sim'
import { startServer } from '../../../apps/server/src/server'
import { Detectors } from '../src/detectors'
import { simTerrain } from '../src/duztech-adapter'
import { fuzzPolicy } from '../src/fuzz'
import { OBS_VERSION } from '../src/obs'
import { runMatch } from '../src/orchestrator'
import { agentSeed, mlpPolicy, randomWeights, type Weights } from '../src/policy'

process.env.DUZ_TEST_LOCKSTEP = '1'
const [a = 'random', b = 'random', dir = '/tmp/dry', from = '1', to = '1', ticks = '30000'] =
  process.argv.slice(2)
const load = (f: string, seed: number): Weights =>
  f === 'random' ? randomWeights(seed) : (JSON.parse(readFileSync(f, 'utf8')) as Weights)
const wa = a === 'fuzz' ? randomWeights(11) : load(a, 11)
const wb = b === 'fuzz' ? randomWeights(12) : load(b, 12)
mkdirSync(dir, { recursive: true })
for (let seed = Number(from); seed <= Number(to); seed++) {
  const port = 19000 + seed
  const srv = startServer(port, { lockstep: true })
  const t0 = Date.now()
  const det = new Detectors()
  let nowTick = 0
  const res = await runMatch({
    url: `ws://localhost:${port}/ws`,
    world: loadArena().world,
    terrain: simTerrain(loadArena()),
    policies: Array.from({ length: 12 }, (_, i) => {
      const pol =
        (i % 2 === 0 ? a : b) === 'fuzz'
          ? fuzzPolicy(agentSeed(seed, 0, i))
          : mlpPolicy(i % 2 === 0 ? wa : wb, agentSeed(seed, 0, i))
      return (obs, step) => {
        const a = pol(obs, step)
        det.decision(i, nowTick, obs, a)
        return a
      }
    }),
    onSnapAny: (agent, sn) => {
      nowTick = Math.max(nowTick, sn.tick)
      if (agent === 0) det.snap(sn)
    },
    rounds: 9999,
    maxTicks: Number(ticks),
    timeoutMs: 110_000,
    meta: {
      game: 'duztech',
      obsVersion: OBS_VERSION,
      tickHz: 100,
      decisionHz: 20,
      cmdsPerMessage: 5,
      latency: 'zero',
      clock: 'virtual 10 ms/tick',
      floodGuard: 'off',
      loadout: 'default',
      seed,
      labelRule:
        wa.train?.labelRule === wb.train?.labelRule
          ? wa.train?.labelRule
          : `A: ${wa.train?.labelRule ?? 'none'}; B: ${wb.train?.labelRule ?? 'none'}`,
      policies: Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? 'A-T' : 'B-CT')),
    },
    lockstep: { step: srv.step, tick: () => [...srv.rooms.values()][0]?.game.tick ?? 0 },
  })
  srv.stop()
  writeFileSync(`${dir}/m${seed}.json`, JSON.stringify(res.aggregate))
  writeFileSync(`${dir}/hits${seed}.txt`, JSON.stringify({ seed, hits: det.hits }, null, 1))
  const byKind: Record<string, number> = {}
  for (const h of det.hits) byKind[h.kind] = (byKind[h.kind] ?? 0) + 1
  console.log(
    JSON.stringify({
      seed,
      ms: Date.now() - t0,
      ticks: res.ticks,
      rounds: res.aggregate.rounds.length,
      kills: res.aggregate.kills.length,
      openRoundTicks: res.aggregate.openRoundTicks,
      hits: byKind,
      score: res.finalScore,
    }),
  )
}
