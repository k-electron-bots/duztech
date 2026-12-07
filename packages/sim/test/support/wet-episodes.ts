import { botThink } from '../../src/bot'
import { botHear } from '../../src/botsense'
import { TICK_RATE } from '../../src/constants'
import { Game } from '../../src/game'
import { loadArena } from '../../src/maps/arena'
import { Rng } from '../../src/rng'

/**
 * Wet-episode tally for row 1.223, the oracle tally's definitions applied to the sim
 * (tools/oracle-wet/oracle_wet.py.txt, kills-falls-drowning/wet-episodes.json). Round-length independent by construction.
 * Basis: alive-bot samples every 2 s (the rig's DUZJ cadence) at several phases of the same run; non-first rounds;
 * wet sample = x in -1925..-1650 and z < -80; entry = first wet sample after a dry one in the same round; depth = distance to
 * the nearer bank edge; outcome from the episode's last wet sample: died (a drown kill within 4.5 s after it), climbed out
 * (a later sample of that bot in that round is dry), censored (round change, other death).
 */
/** Labels are the oracle tally's own (tools/oracle-wet/oracle_wet.py.txt), so classes are matched by name. */
export type Outcome = 'died-drown' | 'climbed-out' | 'censored-roundend' | 'censored-otherdeath'
export interface WetEpisode {
  depth: number
  dwell: number
  outcome: Outcome
}
export interface WetTally {
  aliveBotSeconds: number
  liveSeconds: number
  episodes: WetEpisode[]
  /** Entry depth at the real first wet tick (not decimated): diagnostic only. */
  trueDepth: number[]
  /** Time between the last dry tick and the first wet sample, per episode (s). */
  gapToSample: number[]
  rounds: number
}

const SAMPLE = 2 * TICK_RATE
const wetSample = (x: number, z: number) => x > -1925 && x < -1650 && z < -80
const depthOf = (x: number) => Math.min(Math.abs(x + 1650), Math.abs(x + 1925))

interface Tr {
  t: number
  x: number
  z: number
}

export function tallyWet(seed: number, seconds: number, phases: number[], skill = 1): WetTally[] {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  const hr = new Rng(seed + 1000)
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const out: WetTally[] = phases.map(() => ({
    aliveBotSeconds: 0,
    liveSeconds: 0,
    episodes: [],
    trueDepth: [],
    gapToSample: [],
    rounds: 0,
  }))
  // per phase: samples of the current round per bot
  const rec: Map<number, Tr[]>[] = phases.map(() => new Map())
  const drownKills: { t: number; id: number }[] = []
  let lastPhase = g.phase
  let round = 0
  const wetNow = new Map<number, boolean>()
  const flush = (ph: number, ended: 'round' | 'none') => {
    const tally = out[ph] as WetTally
    for (const [id, sm] of (rec[ph] as Map<number, Tr[]>).entries()) {
      let j = 0
      while (j < sm.length) {
        const s = sm[j] as Tr
        const prevWet = j > 0 && wetSample((sm[j - 1] as Tr).x, (sm[j - 1] as Tr).z)
        if (wetSample(s.x, s.z) && !prevWet) {
          const t0 = s.t
          while (j + 1 < sm.length && wetSample((sm[j + 1] as Tr).x, (sm[j + 1] as Tr).z)) j++
          const last = sm[j] as Tr
          const died = drownKills.some(
            (k) => k.id === id && k.t - last.t >= 0 && k.t - last.t <= 4.5 * TICK_RATE,
          )
          let outcome: Outcome
          if (died) outcome = 'died-drown'
          else if (j < sm.length - 1) outcome = 'climbed-out'
          else outcome = ended === 'round' ? 'censored-roundend' : 'censored-otherdeath'
          tally.episodes.push({
            depth: depthOf(s.x),
            dwell: (last.t - t0) / TICK_RATE + 2,
            outcome,
          })
        }
        j++
      }
    }
    ;(rec[ph] as Map<number, Tr[]>).clear()
  }
  for (let tick = 0; tick < seconds * TICK_RATE; tick++) {
    for (const p of g.players.values()) botThink(g, p, rng, skill)
    const ev = g.step()
    botHear(g, ev, hr)
    for (const e of ev) if (e.t === 'drown' && e.killed) drownKills.push({ t: g.tick, id: e.id })
    if (g.phase !== lastPhase) {
      if (g.phase === 'freeze') {
        round++
        for (let ph = 0; ph < phases.length; ph++) flush(ph, 'round')
      }
      lastPhase = g.phase
    }
    for (const p of g.players.values()) {
      const w = p.alive && p.move.waterLevel >= 1
      if (w && !wetNow.get(p.id) && round >= 1) {
        for (let ph = 0; ph < phases.length; ph++)
          (out[ph] as WetTally).trueDepth.push(depthOf(p.move.pos[0]))
      }
      wetNow.set(p.id, w)
    }
    if (round < 1) continue
    for (let ph = 0; ph < phases.length; ph++) {
      if (g.tick % SAMPLE !== (phases[ph] as number)) continue
      const tally = out[ph] as WetTally
      const m = rec[ph] as Map<number, Tr[]>
      for (const p of g.players.values()) {
        if (!p.alive) continue
        tally.aliveBotSeconds += 2
        const a = m.get(p.id) ?? []
        a.push({ t: g.tick, x: p.move.pos[0], z: p.move.pos[2] })
        m.set(p.id, a)
      }
      if (g.phase === 'live') tally.liveSeconds += 2
    }
  }
  for (let ph = 0; ph < phases.length; ph++) flush(ph, 'none')
  for (let ph = 0; ph < phases.length; ph++) (out[ph] as WetTally).rounds = round
  return out
}
