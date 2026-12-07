import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { botHear } from '../src/botsense'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Sampler, not a gate (skipped unless FIRE=1): the sim side of the oracle fire-exchange framing (docs/oracle-long-range-exchange.md).
// 6T + 6CT stock bots, skill 0.5, window ticks 3000-15000 per seed (120 s; the rig window is t=30..150 s).
//   FIRE=1 SEEDS=20 [OUT=/tmp/fire.json] npx vitest run test/fire-exchange-sampler.test.ts
// Reports whole-window shots/hits per alive and per engaged bot-second, by nearest-enemy distance bucket and weapon, the
// engaged-edge-to-first-shot latency, and the oracle's long-range stretch stats (engaged = the bot's wasEngaging, nearest alive enemy
// >= 800 u in 3D, contiguous, >= 3 s): shots per s, zero-shot fraction, hit ratio, stretches where both sides took damage.
const B = [400, 800, 1200, 1e9]
const bucket = (d: number) => B.findIndex((x) => d < x)
const median = (a: number[]) =>
  a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null
interface Str {
  bot: number
  t0: number
  last: number
  shots: number
  hits: number
  taken: number
}
describe.skipIf(!process.env.FIRE)('fire exchange sampler', () => {
  it('measures', () => {
    const seeds = Number(process.env.SEEDS ?? 20)
    const shots = [0, 0, 0, 0]
    const hits = [0, 0, 0, 0]
    const byW: Record<string, { shots: number; hits: number; kills: number }> = {}
    const W = (w: string) => (byW[w] = byW[w] ?? { shots: 0, hits: 0, kills: 0 })
    let aliveSec = 0
    let engagedSec = 0
    let kills = 0
    const latency: number[] = []
    const stretches: Str[] = []
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game(loadArena(), seed)
      g.awaitingStart = false
      const rng = new Rng(seed)
      for (let i = 0; i < 6; i++) {
        g.addPlayer(i + 1, `t${i}`, 'T', true)
        g.addPlayer(i + 101, `ct${i}`, 'CT', true)
      }
      const edge = new Map<number, number>() // bot -> tick of the engaged rising edge awaiting its first shot
      const wasEng = new Map<number, boolean>()
      const open = new Map<number, Str>()
      const closeStr = (id: number) => {
        const s = open.get(id)
        if (s) stretches.push(s)
        open.delete(id)
      }
      for (let t = 0; t < 15000; t++) {
        for (const p of g.players.values()) botThink(g, p, rng, 0.5)
        const ev: GameEvent[] = g.step()
        botHear(g, ev, rng)
        if (t < 3000) continue
        for (const p of g.players.values()) {
          const m = botMemOf(p)
          if (!p.alive || !m) {
            wasEng.set(p.id, false)
            edge.delete(p.id)
            closeStr(p.id)
            continue
          }
          aliveSec += 0.01
          const eng = !!m.wasEngaging
          if (eng) engagedSec += 0.01
          if (eng && !wasEng.get(p.id)) edge.set(p.id, t)
          if (!eng) edge.delete(p.id)
          wasEng.set(p.id, eng)
          let nd = 1e9
          for (const o of g.players.values())
            if (o.alive && o.team !== p.team)
              nd = Math.min(
                nd,
                Math.hypot(
                  o.move.pos[0] - p.move.pos[0],
                  o.move.pos[1] - p.move.pos[1],
                  o.move.pos[2] - p.move.pos[2],
                ),
              )
          if (eng && nd >= 800) {
            const s = open.get(p.id) ?? { bot: p.id, t0: t, last: t, shots: 0, hits: 0, taken: 0 }
            s.last = t
            open.set(p.id, s)
          } else closeStr(p.id)
        }
        for (const e of ev) {
          if (e.t === 'shot') {
            const p = g.players.get(e.id)
            if (!p) continue
            let nd = 1e9
            for (const o of g.players.values())
              if (o.alive && o.team !== p.team)
                nd = Math.min(
                  nd,
                  Math.hypot(
                    o.move.pos[0] - p.move.pos[0],
                    o.move.pos[1] - p.move.pos[1],
                    o.move.pos[2] - p.move.pos[2],
                  ),
                )
            shots[bucket(nd)]++
            W(p.guns[p.slot]?.weaponId ?? '?').shots++
            const e0 = edge.get(p.id)
            if (e0 !== undefined) {
              latency.push((t - e0) / 100)
              edge.delete(p.id)
            }
            const s = open.get(p.id)
            if (s) s.shots++
          } else if (e.t === 'hit') {
            const p = g.players.get(e.id)
            const o = g.players.get(e.target)
            if (!p || !o) continue
            const d = Math.hypot(
              o.move.pos[0] - p.move.pos[0],
              o.move.pos[1] - p.move.pos[1],
              o.move.pos[2] - p.move.pos[2],
            )
            hits[bucket(d)]++
            W(p.guns[p.slot]?.weaponId ?? '?').hits++
            const s = open.get(p.id)
            if (s) s.hits++
            const so = open.get(o.id)
            if (so) so.taken++
          } else if (e.t === 'kill') {
            kills++
            W(e.weapon).kills++
          }
        }
      }
      for (const id of [...open.keys()]) closeStr(id)
    }
    const S = shots.reduce((a, b) => a + b, 0)
    const H = hits.reduce((a, b) => a + b, 0)
    const long = stretches.filter((s) => (s.last - s.t0) / 100 >= 3)
    const lsec = long.reduce((a, s) => a + (s.last - s.t0) / 100, 0)
    const lshots = long.reduce((a, s) => a + s.shots, 0)
    const lhits = long.reduce((a, s) => a + s.hits, 0)
    const out = {
      seeds,
      aliveBotSec: +aliveSec.toFixed(0),
      engagedBotSec: +engagedSec.toFixed(0),
      shots: S,
      hits: H,
      shotsPerAliveSec: +(S / aliveSec).toFixed(3),
      shotsPerEngagedSec: +(S / engagedSec).toFixed(3),
      hitRate: +(H / S).toFixed(3),
      shotsByBucket: shots,
      hitsByBucket: hits,
      kills,
      byW,
      firstShotLatencyAfterEngagedEdge: {
        n: latency.length,
        median: median(latency),
        p10: [...latency].sort((a, b) => a - b)[Math.floor(latency.length * 0.1)] ?? null,
      },
      longRange: {
        stretchesAnyLength: stretches.length,
        stretches3s: long.length,
        seconds: +lsec.toFixed(1),
        shots: lshots,
        hits: lhits,
        shotsPerSec: +(lshots / lsec).toFixed(3),
        hitRatio: +(lhits / Math.max(1, lshots)).toFixed(3),
        zeroShotFraction: +(
          long.filter((s) => s.shots === 0).length / Math.max(1, long.length)
        ).toFixed(3),
        bothSidedFraction: +(
          long.filter((s) => s.taken > 0).length / Math.max(1, long.length)
        ).toFixed(3),
        longestSec: Math.max(...stretches.map((s) => (s.last - s.t0) / 100)),
      },
    }
    console.log('FIRE', JSON.stringify(out))
    if (process.env.OUT) writeFileSync(process.env.OUT, `${JSON.stringify(out, null, 2)}\n`)
  }, 3000000)
})
