import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { frameTime, spawnCadence, stepCadence } from '../src/botcadence'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// PR A wiring: Upkeep contents (aim products, view spring, look layer, rapid-fire toggle: cs_bot_update.cpp:32-186) run only on the
// bot-think frame (bot.cpp:65-80); movement and fire fields persist between them.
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
/** Upkeep ticks the cadence gives a bot first thought at tick `from` (spawn stamps at that frame time). */
function dueTicks(from: number, n: number): number[] {
  const c = spawnCadence(frameTime(from))
  const out: number[] = []
  for (let t = from; t < from + n; t++) if (stepCadence(c, frameTime(t)).upkeep) out.push(t)
  return out
}
function trace(n: number, mut?: (g: Game, a: Player, t: number) => void) {
  const { g, a, place } = setup()
  const rng = new Rng(3)
  const yaws: number[] = []
  const helds: unknown[] = []
  const first = g.tick
  for (let i = 0; i < n; i++) {
    place(300, 300)
    mut?.(g, a, i)
    botThink(g, a, rng, prof)
    yaws.push(a.input.cmd.yaw)
    helds.push(botMemOf(a)?.held)
    g.step()
  }
  return { yaws, helds, first, g, a }
}
describe('Upkeep cadence in botThink', () => {
  it('the view only changes on Upkeep ticks and the held aim products only on Upkeep ticks', () => {
    const { yaws, helds, first } = trace(60)
    const due = new Set(dueTicks(first, 60).map((t) => t - first))
    let changes = 0
    for (let i = 1; i < yaws.length; i++) {
      if (yaws[i] !== yaws[i - 1]) {
        changes++
        expect(due.has(i)).toBe(true)
      }
      if (helds[i] !== helds[i - 1]) expect(due.has(i)).toBe(true)
    }
    expect(changes).toBeGreaterThan(3)
    // the held object is replaced on every due tick (a new Upkeep product each time)
    for (const i of due) if (i > 0 && i < 60) expect(helds[i]).not.toBe(helds[i - 1])
  })
  it('movement and fire fields persist between Upkeep ticks: the walk command is re-sent every tick', () => {
    const { g, a, place } = setup()
    const rng = new Rng(3)
    let nonZero = 0
    for (let i = 0; i < 12; i++) {
      place(900, 0)
      botThink(g, a, rng, prof)
      if (a.input.cmd.forward !== 0 || a.input.cmd.side !== 0) nonZero++
      g.step()
    }
    expect(nonZero).toBe(12)
  })
  it('no view update at FL_FROZEN (REGAMEDLL_FIXES, cs_bot_update.cpp:177-184): freeze time holds the yaw on Upkeep ticks too', () => {
    const { yaws } = trace(60, (g) => {
      g.freezeUntilTick = g.tick + 1000
    })
    for (let i = 1; i < yaws.length; i++) expect(yaws[i]).toBe(yaws[0])
  })
  it('death drops the stamps and a respawn gets spawn stamps again (bot.cpp:42-43): the first Upkeep is 4 frames after the first alive tick', () => {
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
    const due = dueTicks(start, 12)
    expect(due[0]).toBe(start + 4)
    const seen: number[] = []
    for (let i = 0; i < 12; i++) {
      place(300, 300)
      const before = botMemOf(a)?.held
      botThink(g, a, rng, prof)
      if (botMemOf(a)?.held !== before && before !== undefined) seen.push(g.tick)
      g.step()
    }
    expect(seen[0]).toBe(start + 4)
  })
  it('a bot first seen mid-round gets the spawn stamps: first Upkeep 4 frames after its first think', () => {
    const { g, a, place } = setup()
    const rng = new Rng(3)
    for (let i = 0; i < 500; i++) g.step()
    const start = g.tick
    place(300, 300)
    botThink(g, a, rng, prof)
    expect(botMemOf(a)?.held).toBeNull()
    g.step()
    const ups: number[] = []
    for (let i = 1; i < 10; i++) {
      place(300, 300)
      const before = botMemOf(a)?.held
      botThink(g, a, rng, prof)
      if (botMemOf(a)?.held !== before) ups.push(g.tick - start)
      g.step()
    }
    expect(ups[0]).toBe(4)
    expect(ups[1]).toBe(8)
  })
})
