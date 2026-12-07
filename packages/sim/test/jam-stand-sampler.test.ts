// Sim-side jam/stand sampler that mirrors docs/oracle-jam-stand.md. Opt-in: JAMSTAND=1 RANGE=lo,hi FG=20 npx vitest run <this file>.
// One sample per living bot every 2.0 s, window t=30..150 s, previous position kept across deaths, first nearby player in
// entity order, skill 0.5. Prints one "PJE seed E {...} perN {...}" line per seed; scripts/jam-stand-agg.py aggregates.
import { it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { botHear } from '../src/botsense'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
const FG = Number(process.env.FG ?? 150)
function jams(seed: number, minutes: number) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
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
  const tag = (p: any, k: string) => {
    const m = botMemOf(p) as any
    const hid = m.hide && m.hide.spot !== null && g.tick < m.hide.until
    let s = hid
      ? 'hide'
      : m.polite?.waiting
        ? 'polite'
        : m.attack && m.attack.ambushUntil > g.tick
        ? 'ambushOld'
        : m.camp?.state === 'hold'
          ? 'camp'
          : g.tick < m.unstickUntil
            ? 'unstick'
            : 'other'
    per[k + ':' + s] = (per[k + ':' + s] ?? 0) + 1
  }
  let botSeconds = 0
  const total = minutes * 3600
  for (let t = 0; t < total; t++) {
    for (const p of g.players.values()) botThink(g, p, rng, 0.5)
    // As the room runs a tick: bots think, the game steps, then the bots hear that step's events (same rng).
    botHear(g, g.step(), rng)
    if (t % 200 !== 0) continue // every 2 s of 100 Hz sim ticks
    for (const p of g.players.values()) {
      if (!p.alive) continue
      const inWin = t >= 3000 && t < 15000
      if (inWin) botSeconds += 2
      if (inWin) {
        const e0 = !!(botMemOf(p) as any)?.wasEngaging
        E[e0 ? 'wE' : 'wN'] = (E[e0 ? 'wE' : 'wN'] ?? 0) + 1
      }
      const mm = botMemOf(p) as any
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
      const eng = !!(botMemOf(p) as any)?.wasEngaging
      if (p.input.cmd.forward > 0 && nearAny) {
        tag(p, (eng ? 'E' : 'N') + 'jam')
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
        tag(p, (eng ? 'E' : 'N') + 'stand')
        if ((botMemOf(p) as any)?.friend?.waiting) standWait++
      }
    }
  }
  return { jamEvents, standEvents, standWait, botSeconds, E, per }
}

it.skipIf(!process.env.JAMSTAND)(
  'jam and stand sampler (opt-in)',
  () => {
    const [lo, hi] = (process.env.RANGE ?? '1,30').split(',').map(Number)
    for (let s = lo!; s <= hi!; s++) {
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
