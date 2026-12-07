/**
 * Detector hunt over the source-profile bots (not trained policies): full 6v6-style matches at sim level, no sockets.
 * Every round start hands a random primary to about half of the bots so all weapons get used. Writes one JSONL file of
 * hits (seed, tick, bot, weapon, detail) and one stats line per seed.
 * Run from apps/server: npx tsx ../../packages/evals/scripts/bot-hunt.ts <outFile> <seedFrom> <seedTo> <ticks>
 * Per seed the config varies: team size 1..6, bot difficulty 0..3, a weapon pool offset. One map (the arena).
 */
import { appendFileSync } from 'node:fs'
import {
  botHear,
  botThink,
  fallDamage,
  Game,
  isReloading,
  loadArena,
  newGun,
  type Player,
  pickProfile,
  Rng,
  type TeamId,
  TICK_RATE,
  WEAPONS,
  weapon,
} from '@duztech/sim'
import { decideOverlay } from '../../../apps/client/src/overlay-decision'
import { Detectors, fireDeadWindow } from '../src/detectors'

const [out = '/tmp/hunt.jsonl', from = '1', to = '1', ticksArg = '60000'] = process.argv.slice(2)
const TICKS = Number(ticksArg)
// Repro aid: WATCH=<botId>:<fromTick> prints that bot's state every 20 ticks from then on.
const [watchId, watchFrom] = process.env.WATCH ? process.env.WATCH.split(':').map(Number) : []
const PRIMARIES = WEAPONS.map((w) => w.id).filter((id) => {
  const c = weapon(id).cls
  return c !== 'knife' && c !== 'pistol'
})

interface Mem {
  knifeRun: number
  moveRun: number
  fireWeapon: string
  fireAmmo: number
  fireRun: number
  edges: number
  fired: Set<string>
}
for (let seed = Number(from); seed <= Number(to); seed++) {
  const t0 = Date.now()
  const rng = new Rng(seed * 7919 + 1)
  const g = new Game(loadArena(), seed)
  const per = 1 + (seed % 6)
  const diff = (seed >> 1) % 4
  for (let i = 0; i < per; i++) {
    g.addPlayer(1000 + i, `T${i}`, 'T' as TeamId, true)
    g.addPlayer(1100 + i, `C${i}`, 'CT' as TeamId, true)
  }
  const prof = new Map<number, ReturnType<typeof pickProfile>>()
  for (const p of g.players.values()) prof.set(p.id, pickProfile(diff as 0 | 1 | 2 | 3, rng))
  g.awaitingStart = false
  g.startRound()
  const det = new Detectors()
  const mem = new Map<number, Mem>()
  const hits: Record<string, number> = {}
  const rec = (kind: string, p: Player, detail: string) => {
    const m = mem.get(p.id)!
    const key = `${kind}`
    if (m.fired.has(key)) return
    m.fired.add(key)
    hits[kind] = (hits[kind] ?? 0) + 1
    const gun = p.guns[p.slot]
    appendFileSync(
      out,
      `${JSON.stringify({ seed, tick: g.tick, bot: p.id, team: p.team, weapon: gun?.weaponId ?? 'none', per, diff, kind, detail })}\n`,
    )
  }
  let prevPhase = g.phase
  let roundStart = 0
  let roundIdx = 0
  // Row 1.223 fall bar: damaging falls per alive bot-second in non-first rounds, none fatal. Every
  // fall event is logged with the takeoff point (last on-ground position) for per-edge attribution.
  let aliveTicks = 0
  let aliveTicksLater = 0
  let falls = 0
  let fallsLater = 0
  let fatalFalls = 0
  const lastGround = new Map<number, number[]>()
  const roundTicks: number[] = []
  let weaponRounds = 0
  const assign = () => {
    for (const p of g.players.values()) {
      if (!p.alive || rng.next() < 0.5) continue
      const id = PRIMARIES[Math.floor(rng.next() * PRIMARIES.length)]!
      p.guns[1] = newGun(id)
      p.slot = 1
      weaponRounds++
    }
  }
  assign()
  for (let k = 0; k < TICKS; k++) {
    for (const p of g.players.values()) botThink(g, p, rng, prof.get(p.id)!)
    const ev = g.step()
    botHear(g, ev, rng)
    for (const e of ev) {
      if (e.t !== 'fall') continue
      falls++
      if (roundIdx > 0) fallsLater++
      if (e.killed) fatalFalls++
      const fp = g.players.get(e.id)
      appendFileSync(
        out,
        `${JSON.stringify({ seed, tick: g.tick, bot: e.id, team: fp?.team, per, diff, kind: 'fall', round: roundIdx, dmg: e.dmg, velocity: e.velocity, killed: e.killed, expectedDmg: fallDamage(e.velocity), from: lastGround.get(e.id)?.map(Math.round), land: fp ? fp.move.pos.map(Math.round) : undefined })}\n`,
      )
    }
    if (g.phase === 'freeze' && prevPhase !== 'freeze') {
      roundIdx++
      roundTicks.push(g.tick - roundStart)
      roundStart = g.tick
      for (const m of mem.values()) m.fired.clear()
      assign()
    }
    prevPhase = g.phase
    if (watchId !== undefined && g.tick >= (watchFrom ?? 0) && g.tick % 20 === 0) {
      // watchId 0 = every player
      for (const w of watchId === 0 ? g.players.values() : [g.players.get(watchId)])
        if (w)
          console.log(
            `W t${g.tick} ${g.phase} alive=${w.alive} hp=${Math.round(w.health)} pos=${w.move.pos.map(Math.round)} vel=${w.move.vel.map(Math.round)} water=${w.move.waterLevel} gnd=${w.move.onGround} drown=${w.drownSince} slot=${w.slot} wpn=${w.guns[w.slot]?.weaponId} g1=${w.guns[1]?.weaponId}:${w.guns[1]?.ammo} g2=${w.guns[2]?.weaponId}:${w.guns[2]?.ammo} fire=${w.input.fire} sl=${w.input.slot}`,
          )
    }
    const live = g.phase !== 'freeze'
    const snapPlayers = []
    for (const p of g.players.values()) {
      if (!mem.has(p.id))
        mem.set(p.id, {
          knifeRun: 0,
          moveRun: 0,
          fireWeapon: '',
          fireAmmo: -1,
          fireRun: 0,
          edges: 0,
          fired: new Set(),
        })
      const m = mem.get(p.id)!
      const gun = p.guns[p.slot]
      snapPlayers.push({
        id: p.id,
        pos: p.move.pos,
        vel: p.move.vel,
        yaw: p.move.yaw,
        pitch: p.move.pitch,
        alive: p.alive,
        health: Math.round(p.health),
        armor: Math.floor(p.armor + 1e-6),
        weapon: gun?.weaponId ?? 'knife',
        ammo: gun?.ammo ?? 0,
        reserve: gun?.reserve ?? 0,
      })
      if (!p.alive || !live) {
        m.knifeRun = m.moveRun = m.fireRun = m.edges = 0
        continue
      }
      aliveTicks++
      if (roundIdx > 0) aliveTicksLater++
      if (p.move.onGround) lastGround.set(p.id, [...p.move.pos])
      const wid = gun?.weaponId ?? 'knife'
      const w = weapon(wid)
      // knife held for 22 s with a loaded gun in the other slots (bot safe time is 15 + 5 * aggression s from the freeze end, botcamp.ts)
      const loaded = [1, 2].some((s) => (p.guns[s as 1 | 2]?.ammo ?? 0) > 0)
      m.knifeRun = w.cls === 'knife' && loaded ? m.knifeRun + 1 : 0
      if (m.knifeRun === 2200)
        rec(
          'knife-hold-long',
          p,
          'knife held 22 s (past the 20 s maximum safe time) with a loaded gun in the inventory',
        )
      // wedged
      const sp = Math.hypot(p.move.vel[0], p.move.vel[1])
      const cmd = p.input.cmd
      m.moveRun =
        (Math.abs(cmd.forward) > 0.5 || Math.abs(cmd.side) > 0.5) && p.move.onGround && sp < 5
          ? m.moveRun + 1
          : 0
      if (m.moveRun === 300)
        rec(
          'action-stuck',
          p,
          `moving input, speed ${sp.toFixed(1)} for 3 s at ${p.move.pos.map(Math.round)}`,
        )
      // fire-dead
      if (gun && w.cls !== 'knife') {
        if (
          m.fireWeapon !== wid ||
          gun.ammo !== m.fireAmmo ||
          isReloading(gun) ||
          gun.ammo === 0 ||
          p.input.scope
        ) {
          m.fireWeapon = wid
          m.fireAmmo = gun.ammo
          m.fireRun = p.input.scope ? -400 : 0
          m.edges = 0
        } else {
          m.fireRun++
          if (p.input.fire && (p.input.firePresses ?? 0) > 0) m.edges++
          if (m.fireRun >= fireDeadWindow(wid) * 5 && m.edges >= 5)
            rec(
              'fire-dead',
              p,
              `${m.edges} presses over ${m.fireRun} ticks, ammo stuck at ${gun.ammo}`,
            )
        }
        if (gun.ammo > w.mag || gun.ammo < 0 || gun.reserve < 0)
          rec('out-of-range', p, `ammo ${gun.ammo}/${gun.reserve} mag ${w.mag}`)
      }
      if (p.drownSince !== null)
        rec('drowned', p, `eyes under since tick ${p.drownSince}, at ${p.move.pos.map(Math.round)}`)
      // overlay through the client's own decision function
      const d = decideOverlay({ alive: p.alive, scoped: gun?.scoped ?? 0, weapon: wid })
      if ((gun?.scoped ?? 0) > 0 && w.cls === 'sniper' && !d.scopeOverlayVisible)
        rec('scope-no-overlay', p, 'scoped sniper, overlay hidden')
      if (!((gun?.scoped ?? 0) > 0) && d.scopeOverlayVisible)
        rec('overlay-without-scope', p, 'overlay shown while unscoped')
    }
    det.snap({ t: 'snap', tick: g.tick, players: snapPlayers } as never)
  }
  const tail = g.tick - roundStart
  for (const h of det.hits) {
    hits[h.kind] = (hits[h.kind] ?? 0) + 1
    appendFileSync(
      out,
      `${JSON.stringify({ seed, tick: h.tick, bot: h.agent, per, diff, kind: h.kind, detail: h.detail })}\n`,
    )
  }
  appendFileSync(
    out,
    `${JSON.stringify({ seed, stats: true, per, diff, ticks: g.tick, rounds: roundTicks.length, maxRound: Math.max(0, ...roundTicks), openTail: tail, weaponRounds, hits, aliveSeconds: aliveTicks / TICK_RATE, falls, fatalFalls, fallRate: aliveTicksLater > 0 ? fallsLater / (aliveTicksLater / TICK_RATE) : 0, secs: (Date.now() - t0) / 1000 })}\n`,
  )
}
