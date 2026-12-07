import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { aimGateForClass, botMemOf, botThink } from '../src/bot'
import { FIGHT_GAP, ambushing } from '../src/botattack'
import { ORACLE_DEFAULT_PROFILE, legacyProfile } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

// Sampler, not a gate (skipped unless FIRE=1): the sim side of the oracle fire-exchange framing (docs/oracle-long-range-exchange.md).
// 6T + 6CT bots, the oracle Default profile (ORACLE_DEFAULT_PROFILE) unless PROFILE=legacy (bare skill 0.5, retired baseline), window ticks 3000-15000 per seed (120 s; the rig window is t=30..150 s).
//   FIRE=1 SEEDS=20 [OUT=/tmp/fire.json] npx vitest run test/fire-exchange-sampler.test.ts
// Per tick and alive bot: nd = nearest ALIVE enemy, 3D, any visibility (the oracle analyzer's `nd`); vis = enemy seen (wasEngaging, a
// visible and recognized enemy); att = vis, or the fight is still on within FIGHT_GAP ticks of the last sighting (the sim's attack
// state, the stand-in for IsAttacking). The oracle's engaged flag is att || vis. A long-range stretch is engaged with nd >= 800,
// contiguous, >= 3 s. Reported for the oracle flag (att) and for vis only, with shots per s while vis and while att without vis.
const PROF = process.env.PROFILE === 'legacy' ? legacyProfile(0.5) : ORACLE_DEFAULT_PROFILE
const REACT = Math.round((PROF.reactionTime + PROF.attackDelay) * 100)
const B = [400, 800, 1200, 1e9]
const bucket = (d: number) => B.findIndex((x) => d < x)
const sorted = (a: number[]) => [...a].sort((x, y) => x - y)
const median = (a: number[]) => (a.length ? (sorted(a)[Math.floor(a.length / 2)] as number) : null)
interface Str {
  t0: number
  last: number
  shots: number
  hits: number
  taken: number
  visTicks: number
}
class Tracker {
  open = new Map<number, Str>()
  done: Str[] = []
  tick(id: number, t: number, on: boolean, vis: boolean) {
    const s = this.open.get(id)
    if (!on) {
      if (s) this.done.push(s)
      this.open.delete(id)
      return
    }
    const x = s ?? { t0: t, last: t, shots: 0, hits: 0, taken: 0, visTicks: 0 }
    x.last = t
    if (vis) x.visTicks++
    this.open.set(id, x)
  }
  close(id: number) {
    this.tick(id, 0, false, false)
  }
  shot(id: number) {
    const s = this.open.get(id)
    if (s) s.shots++
  }
  hit(id: number, target: number) {
    const s = this.open.get(id)
    if (s) s.hits++
    const o = this.open.get(target)
    if (o) o.taken++
  }
  report() {
    const all = [...this.done, ...this.open.values()]
    const long = all.filter((s) => (s.last - s.t0) / 100 >= 3)
    const sec = long.reduce((a, s) => a + (s.last - s.t0) / 100, 0)
    const shots = long.reduce((a, s) => a + s.shots, 0)
    const hits = long.reduce((a, s) => a + s.hits, 0)
    const visSec = long.reduce((a, s) => a + s.visTicks / 100, 0)
    return {
      stretchesAnyLength: all.length,
      stretches3s: long.length,
      seconds: +sec.toFixed(1),
      visibleFractionOfSeconds: +(visSec / Math.max(1e-9, sec)).toFixed(3),
      shots,
      hits,
      shotsPerSec: +(shots / Math.max(1e-9, sec)).toFixed(3),
      hitRatio: +(hits / Math.max(1, shots)).toFixed(3),
      zeroShotFraction: +(
        long.filter((s) => s.shots === 0).length / Math.max(1, long.length)
      ).toFixed(3),
      shooterDamagedFraction: +(
        long.filter((s) => s.taken > 0).length / Math.max(1, long.length)
      ).toFixed(3),
      longestSec: Math.max(0, ...all.map((s) => (s.last - s.t0) / 100)),
    }
  }
}

describe.skipIf(!process.env.FIRE)('fire exchange sampler', () => {
  it('measures', () => {
    const seeds = Number(process.env.SEEDS ?? 20)
    const shots = [0, 0, 0, 0]
    const hits = [0, 0, 0, 0]
    const byW: Record<string, { shots: number; hits: number; kills: number }> = {}
    const W = (w: string) => {
      byW[w] = byW[w] ?? { shots: 0, hits: 0, kills: 0 }
      return byW[w] as { shots: number; hits: number; kills: number }
    }
    let aliveSec = 0
    let visSec = 0
    let attSec = 0
    let visShots = 0
    let attNoVisShots = 0
    let attNoVisSec = 0
    let farAttSec = 0
    let farVisSec = 0
    let kills = 0
    const latency: number[] = []
    // what a visible bot is doing, per tick (exclusive, first match): firing, reloading, retreat, ambush, reaction wait, fire delay, other
    const cls: Record<string, number> = {}
    // Episodes (the judge's definition): a visible rising edge on an alive bot after the window start, ended by the visible
    // flag dropping or death; fired = a shot with the weapon held at the edge before it ends (censored at the end).
    const ep = new Map<number, { t0: number; w: string; fired: number }>()
    const epDone: { len: number; lat: number | null }[] = []
    const endEp = (id: number, t: number) => {
      const e = ep.get(id)
      if (!e) return
      epDone.push({ len: (t - e.t0) / 100, lat: e.fired >= 0 ? (e.fired - e.t0) / 100 : null })
      ep.delete(id)
    }
    // Same episode definition on the RECOGNIZED flag: visible and past reaction time + attack delay since first sight. The source's
    // IsEnemyVisible only turns on once the reaction-delayed queue yields the enemy (cs_bot_update.cpp:342, cs_bot_vision.cpp:1079-1100).
    const rep = new Map<number, { t0: number; w: string; fired: number }>()
    const repDone: { len: number; lat: number | null }[] = []
    const endRep = (id: number, t: number) => {
      const e = rep.get(id)
      if (!e) return
      repDone.push({ len: (t - e.t0) / 100, lat: e.fired >= 0 ? (e.fired - e.t0) / 100 : null })
      rep.delete(id)
    }
    let retreatStarts = 0
    const prevRet = new Map<number, number>()
    let engFrames = 0
    let engNearest = 0
    const trkAtt = new Tracker()
    const trkVis = new Tracker()
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game(loadArena(), seed)
      g.awaitingStart = false
      const rng = new Rng(seed)
      for (let i = 0; i < 6; i++) {
        g.addPlayer(i + 1, `t${i}`, 'T', true)
        g.addPlayer(i + 101, `ct${i}`, 'CT', true)
      }
      const edge = new Map<number, number>()
      const wasVis = new Map<number, boolean>()
      const nearest = (p: { team: string; move: { pos: number[] } }) => {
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
        return nd
      }
      for (let t = 0; t < 15000; t++) {
        for (const p of g.players.values()) botThink(g, p, rng, PROF)
        const ev: GameEvent[] = g.step()
        botHear(g, ev, rng)
        if (t < 3000) continue
        const shooters = new Set<number>()
        const shotW = new Map<number, string>()
        for (const e of ev)
          if (e.t === 'shot') {
            shooters.add(e.id)
            const sw = g.players.get(e.id)
            shotW.set(e.id, sw?.guns[sw.slot]?.weaponId ?? '?')
          }
        const vis = new Map<number, boolean>()
        const att = new Map<number, boolean>()
        for (const p of g.players.values()) {
          const m = botMemOf(p)
          if (!p.alive || !m) {
            endEp(p.id, t)
            endRep(p.id, t)
            wasVis.set(p.id, false)
            edge.delete(p.id)
            trkAtt.close(p.id)
            trkVis.close(p.id)
            continue
          }
          aliveSec += 0.01
          if (m.attack.retreatUntil > (prevRet.get(p.id) ?? 0) && m.attack.retreatUntil > t)
            retreatStarts++
          prevRet.set(p.id, m.attack.retreatUntil)
          const v = !!m.wasEngaging
          const a = v || (m.fightSince >= 0 && g.tick - m.lastEngaged <= FIGHT_GAP)
          vis.set(p.id, v)
          att.set(p.id, a)
          if (v) visSec += 0.01
          if (a) attSec += 0.01
          if (a && !v) attNoVisSec += 0.01
          if (v && !wasVis.get(p.id)) {
            edge.set(p.id, t)
            if (t > 3000) ep.set(p.id, { t0: t, w: p.guns[p.slot]?.weaponId ?? '?', fired: -1 })
          }
          if (!v) endEp(p.id, t)
          const rec = v && t - m.seenSince > REACT
          if (rec && !rep.has(p.id) && t > 3000)
            rep.set(p.id, { t0: t, w: p.guns[p.slot]?.weaponId ?? '?', fired: -1 })
          if (!rec) endRep(p.id, t)
          {
            const e = rep.get(p.id)
            const w = shotW.get(p.id)
            if (e && e.fired < 0 && w !== undefined && w === e.w) e.fired = t
          }
          {
            const e = ep.get(p.id)
            const w = shotW.get(p.id)
            if (e && e.fired < 0 && w !== undefined && w === e.w) e.fired = t
          }
          if (!v) edge.delete(p.id)
          wasVis.set(p.id, v)
          const nd = nearest(p)
          if (a) {
            engFrames++
            let nid = -1
            let best = 1e9
            for (const o of g.players.values()) {
              if (!o.alive || o.team === p.team) continue
              const d = Math.hypot(
                o.move.pos[0] - p.move.pos[0],
                o.move.pos[1] - p.move.pos[1],
                o.move.pos[2] - p.move.pos[2],
              )
              if (d < best) {
                best = d
                nid = o.id
              }
            }
            if (m.lastFoe && m.lastFoe.id === nid) engNearest++
          }
          if (a && nd >= 800) farAttSec += 0.01
          if (v && nd >= 800) farVisSec += 0.01
          trkAtt.tick(p.id, t, a && nd >= 800, v)
          trkVis.tick(p.id, t, v && nd >= 800, v)
          if (v) {
            const gun = p.guns[p.slot]
            const foe = m.lastFoe
            const yawErr = foe
              ? Math.abs(
                  (((Math.atan2(foe.move.pos[1] - p.move.pos[1], foe.move.pos[0] - p.move.pos[0]) *
                    180) /
                    Math.PI -
                    p.move.yaw +
                    540) %
                    360) -
                    180,
                )
              : 0
            const r2 = foe
              ? Math.hypot(foe.move.pos[0] - p.move.pos[0], foe.move.pos[1] - p.move.pos[1])
              : 0
            const k = shooters.has(p.id)
              ? 'firing'
              : gun && gun.reloadDoneTick > 0
                ? 'reloading'
                : gun && gun.ammo === 0
                  ? 'clipEmpty'
                  : gun?.weaponId === 'knife'
                    ? 'knifeOut'
                    : t < m.attack.retreatUntil
                      ? 'retreat'
                      : ambushing(m.attack, t)
                        ? 'ambush'
                        : t - m.seenSince <= REACT
                          ? 'reactionWait'
                          : t <= m.fireAt
                            ? 'fireDelay'
                            : foe &&
                                !aimGateForClass(
                                  yawErr,
                                  r2,
                                  gun ? weapon(gun.weaponId).cls : undefined,
                                )
                              ? 'aimGate(approx)'
                              : 'other'
            cls[k] = (cls[k] ?? 0) + 0.01
          }
        }
        for (const e of ev) {
          if (e.t === 'shot') {
            const p = g.players.get(e.id)
            if (!p) continue
            shots[bucket(nearest(p))]++
            W(p.guns[p.slot]?.weaponId ?? '?').shots++
            const e0 = edge.get(p.id)
            if (e0 !== undefined) {
              latency.push((t - e0) / 100)
              edge.delete(p.id)
            }
            if (vis.get(p.id)) visShots++
            else if (att.get(p.id)) attNoVisShots++
            trkAtt.shot(p.id)
            trkVis.shot(p.id)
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
            trkAtt.hit(p.id, o.id)
            trkVis.hit(p.id, o.id)
          } else if (e.t === 'kill') {
            kills++
            W(e.weapon).kills++
          }
        }
      }
      for (const id of g.players.keys()) {
        trkAtt.close(id)
        trkVis.close(id)
      }
    }
    const S = shots.reduce((a, b) => a + b, 0)
    const H = hits.reduce((a, b) => a + b, 0)
    const sec = (o: Record<string, number>) =>
      Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(0)]))
    const out = {
      seeds,
      profile: process.env.PROFILE === 'legacy' ? 'legacy skill 0.5' : 'ORACLE_DEFAULT_PROFILE',
      main: process.env.MAINSHA ?? '',
      aliveBotSec: +aliveSec.toFixed(0),
      visibleBotSec: +visSec.toFixed(0),
      attackStateBotSec: +attSec.toFixed(0),
      attackStateWithoutVisibleBotSec: +attNoVisSec.toFixed(0),
      shots: S,
      hits: H,
      shotsPerAliveSec: +(S / aliveSec).toFixed(3),
      shotsPerVisibleSec: +(visShots / visSec).toFixed(3),
      shotsWhileVisible: visShots,
      shotsInAttackStateWithoutVisible: attNoVisShots,
      hitRate: +(H / S).toFixed(3),
      shotsByBucket: shots,
      hitsByBucket: hits,
      shareShotsUnder400: +(shots[0] / S).toFixed(4),
      engagedLongRangeSecPerAliveSec: {
        attackState: +(farAttSec / aliveSec).toFixed(3),
        visible: +(farVisSec / aliveSec).toFixed(3),
      },
      episodes: (() => {
        const all = epDone
        const ge1 = all.filter((e) => e.len >= 1)
        const lat = sorted(all.filter((e) => e.lat !== null).map((e) => e.lat as number))
        const q = (f: number) => (lat.length ? lat[Math.floor(lat.length * f)] : null)
        return {
          n: all.length,
          firedFraction: +(
            all.filter((e) => e.lat !== null).length / Math.max(1, all.length)
          ).toFixed(3),
          n1s: ge1.length,
          firedFraction1s: +(
            ge1.filter((e) => e.lat !== null).length / Math.max(1, ge1.length)
          ).toFixed(3),
          latencyP25: q(0.25),
          latencyMedian: q(0.5),
          latencyP75: q(0.75),
        }
      })(),
      episodesRecognized: (() => {
        const all = repDone
        const ge1 = all.filter((e) => e.len >= 1)
        const lat = sorted(all.filter((e) => e.lat !== null).map((e) => e.lat as number))
        const q = (f: number) => (lat.length ? lat[Math.floor(lat.length * f)] : null)
        return {
          n: all.length,
          firedFraction: +(
            all.filter((e) => e.lat !== null).length / Math.max(1, all.length)
          ).toFixed(3),
          n1s: ge1.length,
          firedFraction1s: +(
            ge1.filter((e) => e.lat !== null).length / Math.max(1, ge1.length)
          ).toFixed(3),
          latencyP25: q(0.25),
          latencyMedian: q(0.5),
          latencyP75: q(0.75),
        }
      })(),
      enemyIsNearestAmongEngagedFrames: +(engNearest / Math.max(1, engFrames)).toFixed(3),
      retreatStarts,
      retreatStartsPerVisibleSec: +(retreatStarts / visSec).toFixed(4),
      kills,
      byW,
      visibleBotSecondsByWhatTheBotIsDoing: sec(cls),
      firstShotLatencyAfterVisibleEdge: {
        n: latency.length,
        median: median(latency),
        p10: sorted(latency)[Math.floor(latency.length * 0.1)] ?? null,
      },
      longRangeOracleFlag_attackState: trkAtt.report(),
      longRangeVisibleOnly: trkVis.report(),
    }
    console.log('FIRE', JSON.stringify(out))
    if (process.env.OUT) writeFileSync(process.env.OUT, `${JSON.stringify(out, null, 2)}\n`)
  }, 3000000)
})
