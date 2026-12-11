// Sim-side jam/stand sampler that mirrors docs/oracle-jam-stand.md. Opt-in: JAMSTAND=1 RANGE=lo,hi FG=20 npx vitest run <this file>.
// One sample per living bot every 2.0 s, window t=30..150 s, previous position kept across deaths, first nearby player in
// entity order. Profile: the oracle Default block (non-legacy) unless PROFILE=legacy (the old bare 0.5, retired baseline);
// WMIX=1 gives starting primaries from the oracle kill-weapon mix (approximation, buy exempt; harness setting, off by default).
// Skill 0.5. Prints one "PJE seed E {...} perN {...}" line per seed; scripts/jam-stand-agg.py aggregates.
import { it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { ORACLE_DEFAULT_PROFILE } from '../src/botprofile'
import { botHear } from '../src/botsense'
import { newGun } from '../src/gun'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { requireValue } from './support/require-value'

// The sampler still recognizes the historical optional diagnostic fields when present.
type SampleMem = NonNullable<ReturnType<typeof botMemOf>> & {
  hide?: { spot: unknown; until: number }
  friend?: { waiting: boolean }
}
const sampleMem = (player: Player): SampleMem | undefined => botMemOf(player)
const FG = Number(process.env.FG ?? 150)
const WHO = process.env.PROFILE === 'legacy' ? 0.5 : ORACLE_DEFAULT_PROFILE
// Oracle kill-weapon mix (docs/oracle-kills-falls-drowning.md): approximation of what bots carried from 74 primaries across all kill lines incl. join rounds (the doc's 75 excludes join rounds); 'none' = pistol only. Teamwork 50 is documented but unmodeled (no profile field, no pin).
const MIX: [string, number][] = [
  ['m4a1', 34],
  ['tmp', 10],
  ['mp5', 7],
  ['ump45', 5],
  ['p90', 3],
  ['m3', 3],
  ['awp', 3],
  ['scout', 2],
  ['m249', 2],
  ['galil', 2],
  ['xm1014', 1],
  ['famas', 1],
  ['aug', 1],
  ['none', 25],
]
function jams(seed: number, minutes: number) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  const mixRng = new Rng(seed + 999)
  const given = new Map<number, number>()
  let freezes = 0
  let prevPhase = ''
  let liveStart = -1
  const rounds: number[] = []
  const firstKills: number[] = []
  let firstKill = -1
  for (let i = 0; i < 6; i++) {
    g.addPlayer(i + 1, `t${i}`, 'T', true)
    g.addPlayer(i + 101, `ct${i}`, 'CT', true)
  }
  const last = new Map<number, { x: number; y: number; t: number }>()
  let jamEvents = 0
  let standEvents = 0
  let standWait = 0
  const E: Record<string, number> = {
    jamE: 0,
    jamN: 0,
    standE: 0,
    standN: 0,
    wE: 0,
    wN: 0,
    wA: 0,
    wB: 0,
    standA: 0,
    standB: 0,
    jamA: 0,
    jamB: 0,
  }
  const per: Record<string, number> = {}
  const tag = (p: Player, k: string) => {
    const m = requireValue(sampleMem(p), `bot memory for ${p.id}`)
    const hid = m.hide && m.hide.spot !== null && g.tick < m.hide.until
    const s = hid
      ? 'hide'
      : m.attack && m.attack.ambushUntil > g.tick
        ? 'ambushOld'
        : m.camp?.state === 'hold'
          ? 'camp'
          : g.tick < m.unstickUntil
            ? 'unstick'
            : 'other'
    const key = `${k}:${s}`
    per[key] = (per[key] ?? 0) + 1
  }
  let botSeconds = 0
  const total = minutes * 3600
  for (let t = 0; t < total; t++) {
    if (g.phase === 'freeze' && prevPhase !== 'freeze') freezes++
    prevPhase = g.phase
    if (process.env.WMIX && g.phase === 'freeze')
      for (const p of g.players.values()) {
        if (!p.alive || given.get(p.id) === freezes) continue
        given.set(p.id, freezes)
        if (p.guns[1]) continue
        let r = mixRng.next() * 99
        let id = 'none'
        for (const [n, w] of MIX) {
          id = n
          if (r < w) break
          r -= w
        }
        if (id !== 'none') p.guns[1] = newGun(id)
      }
    for (const p of g.players.values()) botThink(g, p, rng, WHO)
    // As the room runs a tick: bots think, the game steps, then the bots hear that step's events (same rng).
    const evs = g.step()
    if (g.phase === 'live' && liveStart < 0) liveStart = t
    for (const e of evs) {
      if (e.t === 'kill' && firstKill < 0 && liveStart >= 0) {
        firstKill = (t - liveStart) / 100
        firstKills.push(firstKill)
      }
      if (e.t === 'roundEnd' && liveStart >= 0) {
        rounds.push((t - liveStart) / 100)
        liveStart = -1
        firstKill = -1
      }
    }
    botHear(g, evs, rng)
    if (t % 200 !== 0) continue // every 2 s of 100 Hz sim ticks
    for (const p of g.players.values()) {
      if (!p.alive) continue
      const inWin = t >= 3000 && t < 15000
      if (inWin) botSeconds += 2
      if (inWin) {
        const e0 = !!sampleMem(p)?.wasEngaging
        E[e0 ? 'wE' : 'wN'] = (E[e0 ? 'wE' : 'wN'] ?? 0) + 1
      }
      const mm = sampleMem(p)
      const A = !!(mm && mm.fightSince >= 0 && g.tick - mm.lastEngaged <= FG)
      if (inWin) E[A ? 'wA' : 'wB']++
      const prev = last.get(p.id)
      last.set(p.id, { x: p.move.pos[0], y: p.move.pos[1], t })
      if (!prev || !inWin) continue
      const moved = Math.hypot(p.move.pos[0] - prev.x, p.move.pos[1] - prev.y)
      if (moved >= 4) continue
      let nearMate = false
      let nearAny = false
      for (const o of g.players.values()) {
        if (o.id === p.id || !o.alive) continue
        const d = Math.hypot(o.move.pos[0] - p.move.pos[0], o.move.pos[1] - p.move.pos[1])
        if (d < 40 && Math.abs(o.move.pos[2] - p.move.pos[2]) < 72) {
          nearAny = true
          if (o.team === p.team) nearMate = true
          break
        }
      }
      // The original metric: only windows where the bot still pushes forward.
      const eng = !!sampleMem(p)?.wasEngaging
      if (p.input.cmd.forward > 0 && nearAny) {
        tag(p, `${eng ? 'E' : 'N'}jam`)
        E[A ? 'jamA' : 'jamB']++
        jamEvents++
        E[eng ? 'jamE' : 'jamN']++
      }
      // The forward-agnostic standstill metric: a bot frozen next to a teammate counts whether or not the
      // unstick has already zeroed its push, so a fix cannot hide stuck time behind forward 0.
      if (nearMate) {
        E[A ? 'standA' : 'standB']++
        standEvents++
        E[eng ? 'standE' : 'standN']++
        tag(p, `${eng ? 'E' : 'N'}stand`)
        if (sampleMem(p)?.friend?.waiting) standWait++
      }
    }
  }
  return { jamEvents, standEvents, standWait, botSeconds, E, per, rounds, firstKills, liveStart }
}

it.skipIf(!process.env.JAMSTAND)(
  'jam and stand sampler (opt-in)',
  () => {
    const [lo, hi] = (process.env.RANGE ?? '1,30').split(',').map(Number)
    const end = requireValue(hi, 'sampler end seed')
    for (let s = requireValue(lo, 'sampler start seed'); s <= end; s++) {
      const r = jams(s, 2.5)
      const d = r.botSeconds / 2
      console.log(
        'PJE',
        s,
        'E',
        JSON.stringify(r.E),
        'perN',
        JSON.stringify(r.per),
        'bs',
        r.botSeconds,
      )
      console.log(
        'PJR',
        s,
        JSON.stringify({
          rounds: r.rounds,
          firstKills: r.firstKills,
          open: r.liveStart >= 0 ? 1 : 0,
        }),
      )
      console.log(
        'PJ',
        s,
        'jam',
        (r.jamEvents / d).toFixed(4),
        'stand',
        (r.standEvents / d).toFixed(4),
        'standInWait',
        (r.standWait / d).toFixed(4),
        'ev',
        r.jamEvents,
        r.standEvents,
        r.standWait,
        'bs',
        r.botSeconds,
      )
    }
  },
  600000,
)
