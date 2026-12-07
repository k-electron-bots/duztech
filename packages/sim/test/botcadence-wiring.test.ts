import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { frameTime, spawnCadence, stepCadence } from '../src/botcadence'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// PR A/B wiring: Upkeep contents (aim products, view spring, look layer, rapid-fire toggle: cs_bot_update.cpp:32-186) run only on the
// bot-think frame (bot.cpp:65-80); the decision pass (ResetCommand + Update) runs only on the full-think frame nested in it, and the
// command (speeds, buttons) persists between. Timing suite: runs with the seam off.
noticeAlways()
const prof = { skill: 0.5, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
function setup() {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = -4000
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const gun = newGun('m4a1')
  gun.reserve = 900
  gun.ammo = 30
  a.guns[1] = gun
  a.slot = 1
  const foe = g.players.get(2) as Player
  foe.health = 100000
  const place = (x: number, y: number) => {
    foe.move.pos = [a.move.pos[0] + x, a.move.pos[1] + y, a.move.pos[2]]
    foe.move.vel = [0, 0, 0]
    foe.move.yaw = 0
  }
  return { g, a, foe, place }
}
/** Upkeep and Update ticks the cadence gives a bot first thought at tick `from` (spawn stamps at that frame time). */
function cadenceTicks(from: number, n: number): { up: number[]; full: number[] } {
  const c = spawnCadence(frameTime(from))
  const up: number[] = []
  const full: number[] = []
  for (let t = from; t < from + n; t++) {
    const st = stepCadence(c, frameTime(t))
    if (st.upkeep) up.push(t)
    if (st.full) full.push(t)
  }
  return { up, full }
}
/** Per tick: the view yaw, the held aim product, the command forward and whether the full think ran (the Update stamp moved). */
function trace(n: number, mut?: (g: Game, a: Player, t: number) => void, at = [300, 300]) {
  const { g, a, place } = setup()
  const rng = new Rng(3)
  const yaws: number[] = []
  const helds: unknown[] = []
  const fwd: number[] = []
  const fullAt: number[] = []
  const first = g.tick
  let lastFull = botMemOf(a)?.cad?.nextFull
  for (let i = 0; i < n; i++) {
    place(at[0], at[1])
    mut?.(g, a, i)
    botThink(g, a, rng, prof)
    const nf = botMemOf(a)?.cad?.nextFull
    if (nf !== lastFull && i > 0) fullAt.push(g.tick)
    lastFull = nf
    yaws.push(a.input.cmd.yaw)
    helds.push(botMemOf(a)?.held)
    fwd.push(a.input.cmd.forward)
    g.step()
  }
  return { yaws, helds, fwd, fullAt, first, g, a }
}
describe('Upkeep and Update cadence in botThink', () => {
  it('the decision pass runs only on the full-think frame: 12 frames after the first think, then every 12 (3 Upkeeps)', () => {
    const { fullAt, first } = trace(60)
    const want = cadenceTicks(first, 60).full.filter((t) => t > first)
    expect(fullAt).toEqual(want)
    expect(want.length).toBeGreaterThanOrEqual(4)
    expect(want[0]).toBe(first + 12)
    for (let i = 1; i < want.length; i++) expect(want[i] - want[i - 1]).toBe(12)
  })
  it('the Update gap is a sum of Upkeep gaps: every full frame is an Upkeep frame (Update nested in Upkeep, bot.cpp:65-80)', () => {
    const { up, full } = cadenceTicks(1000, 400)
    for (const t of full) expect(up).toContain(t)
    const upGaps = up.slice(1).map((t, i) => t - up[i])
    expect(Math.min(...upGaps)).toBe(4)
    expect(Math.max(...upGaps)).toBe(4)
    const fullGaps = full.slice(1).map((t, i) => t - full[i])
    for (const g of fullGaps) expect(g % 4).toBe(0)
    // The stock capture also shows 120 and 130 ms Update gaps (Upkeep 40 ms 85%, 50 ms 14%): that tail is not modelled, the sim is deterministic.
  })
  it('the view only changes on Upkeep ticks and the held aim products only on Upkeep ticks', () => {
    const { yaws, helds, first } = trace(60)
    const due = new Set(cadenceTicks(first, 60).up.map((t) => t - first))
    let changes = 0
    for (let i = 1; i < yaws.length; i++) {
      if (yaws[i] !== yaws[i - 1]) {
        changes++
        expect(due.has(i)).toBe(true)
      }
      if (helds[i] !== helds[i - 1]) expect(due.has(i)).toBe(true)
    }
    expect(changes).toBeGreaterThan(3)
    // once an Update has picked the enemy, every due tick replaces the held product (a new Upkeep product each time)
    for (const i of due) if (i > 12 && i < 60) expect(helds[i]).not.toBe(helds[i - 1])
  })
  it('the command persists between Updates: forward is constant over each 12-frame period and nonzero once walking', () => {
    const { fwd, fullAt, first } = trace(60, undefined, [900, 0])
    const starts = fullAt.map((t) => t - first)
    expect(starts.length).toBeGreaterThanOrEqual(3)
    for (let k = 0; k + 1 < starts.length; k++) {
      const seg = fwd.slice(starts[k], starts[k + 1])
      for (const v of seg) expect(v).toBe(seg[0])
    }
    expect(fwd[starts[0]]).not.toBe(0)
    // SUPERSEDED: nonZero 12 of 12 from the first tick; a fresh bot has no Update until 12 frames after its first think.
    expect(fwd.slice(0, 12).every((v) => v === 0)).toBe(true)
  })
  it('no view update at FL_FROZEN (REGAMEDLL_FIXES, cs_bot_update.cpp:177-184): freeze time holds the yaw on Upkeep ticks too', () => {
    const { yaws } = trace(60, (g) => {
      g.freezeUntilTick = g.tick + 1000
    })
    for (let i = 1; i < yaws.length; i++) expect(yaws[i]).toBe(yaws[0])
  })
  it('death drops the stamps and a respawn gets spawn stamps again (bot.cpp:42-43): first Update 12 frames after the first alive tick', () => {
    const { g, a, place } = setup()
    const rng = new Rng(3)
    for (let i = 0; i < 30; i++) {
      place(300, 300)
      botThink(g, a, rng, prof)
      g.step()
    }
    a.alive = false
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.cad).toBeNull()
    for (let i = 0; i < 10; i++) g.step()
    a.alive = true
    const start = g.tick
    const want = cadenceTicks(start, 24).full.filter((t) => t > start)
    expect(want[0]).toBe(start + 12)
    const seen: number[] = []
    let lastFull: number | undefined
    for (let i = 0; i < 24; i++) {
      place(300, 300)
      botThink(g, a, rng, prof)
      const nf = botMemOf(a)?.cad?.nextFull
      if (lastFull !== undefined && nf !== lastFull) seen.push(g.tick)
      lastFull = nf
      g.step()
    }
    expect(seen).toEqual(want)
  })
  it('a bot first seen mid-round gets the spawn stamps: first Upkeep 4 frames and first Update 12 frames after its first think', () => {
    const { g, a, place } = setup()
    const rng = new Rng(3)
    for (let i = 0; i < 500; i++) g.step()
    const start = g.tick
    place(300, 300)
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.held).toBeNull()
    g.step()
    const ups: number[] = []
    const fulls: number[] = []
    let lastFull = botMemOf(a)?.cad?.nextFull
    let lastYaw = a.input.cmd.yaw
    for (let i = 1; i < 14; i++) {
      place(300, 300)
      botThink(g, a, rng, prof)
      const nf = botMemOf(a)?.cad?.nextFull
      if (nf !== lastFull) fulls.push(g.tick - start)
      lastFull = nf
      if (a.input.cmd.yaw !== lastYaw) ups.push(g.tick - start)
      lastYaw = a.input.cmd.yaw
      g.step()
    }
    expect(fulls).toEqual([12])
    expect(
      cadenceTicks(start, 14)
        .up.slice(0, 2)
        .map((t) => t - start),
    ).toEqual([4, 8])
    for (const u of ups) expect(u % 4).toBe(0)
  })
})
