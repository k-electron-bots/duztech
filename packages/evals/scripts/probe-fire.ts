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
let fireDec = 0
let totalDec = 0
let enemySeen = 0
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
  let firstContactTick: number | undefined
  const fireAim: number[] = []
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
        if (process.env.PROBE_AGENT !== undefined && i === Number(process.env.PROBE_AGENT)) {
          const lo = Number(process.env.PROBE_LO ?? 0)
          const hi = Number(process.env.PROBE_HI ?? 1e9)
          if (nowTick >= lo && nowTick <= hi) {
            const game = [...srv.rooms.values()][0]?.game as any
            const pid = [...game.players.keys()].sort((x: number, y: number) => x - y)[i]
            const pl = game.players.get(pid)
            const gs = pl?.guns?.[pl.slot]
            console.log(
              `DBG t=${nowTick} fire=${a.fire} scope=${a.scope} slot=${a.slot} w=${obs.self.weapon} ammo=${obs.self.ammo} alive=${obs.self.alive} pslot=${pl?.slot} nft=${gs?.nextFireTick} rdt=${gs?.reloadDoneTick} sil=${gs?.silenced} nst=${gs?.nextSecondaryTick} inpFire=${pl?.input?.fire} inpHold=${pl?.input?.hold} dt=${pl?.input?.dt}`,
            )
          }
        }
        det.decision(i, nowTick, obs, a)
        totalDec++
        if (a.fire) {
          fireDec++
          if (obs.enemies.length) fireAim.push(Math.abs(obs.enemies[0].relYaw))
        }
        if (obs.enemies.length) {
          enemySeen++
          if (firstContactTick === undefined) firstContactTick = nowTick
        }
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
      fireDec,
      totalDec,
      enemySeen,
      firstContactTick,
      fireAimCount: fireAim.length,
      fireAimAbsDeg: fireAim.length
        ? {
            median: [...fireAim].sort((x, y) => x - y)[Math.floor(fireAim.length / 2)],
            p10: [...fireAim].sort((x, y) => x - y)[Math.floor(fireAim.length / 10)],
            p90: [...fireAim].sort((x, y) => x - y)[Math.floor((fireAim.length * 9) / 10)],
          }
        : null,
      firstRound: res.aggregate.rounds[0],
      firstKill: res.aggregate.kills[0],
    }),
  )
}
