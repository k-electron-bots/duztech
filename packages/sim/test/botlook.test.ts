import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { botMemOf, botThink, lookAtSpot } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Decision-logic breadth: every tick is a full Update frame (test seam).
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180
/** World direction (degrees) a command walks in: forward along the yaw, side to its right. */
const walkDir = (c: { yaw: number; forward: number; side: number }) => {
  const r = (c.yaw * Math.PI) / 180
  return (
    (Math.atan2(
      Math.sin(r) * c.forward - Math.cos(r) * c.side,
      Math.cos(r) * c.forward + Math.sin(r) * c.side,
    ) *
      180) /
    Math.PI
  )
}

describe('look-at override keeps the way a bot walks', () => {
  const make = (withEnemy = false) => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    if (withEnemy) g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    if (!withEnemy) a.guns[1] = a.guns[1] ?? ({} as never) // armed, so it roams instead of fetching a pickup
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    return { g, a, rng: new Rng(3) }
  }
  const warm = (w: ReturnType<typeof make>, n: number) => {
    for (let t = 0; t < n; t++) {
      botThink(w.g, w.a, w.rng, 0.6)
      w.g.step()
    }
  }
  it('turns the view toward the spot while the walking direction is unchanged', () => {
    const free = make()
    const look = make()
    warm(free, 30)
    warm(look, 30)
    const here = look.a.move.pos
    const yaw0 = look.a.input.cmd.yaw
    // a spot behind the bot's current heading
    const rad = ((yaw0 + 180) * Math.PI) / 180
    const spot: Vec3 = [here[0] + Math.cos(rad) * 300, here[1] + Math.sin(rad) * 300, here[2]]
    lookAtSpot(look.a, spot, look.g.tick, 120)
    // The view moves on Upkeep frames (every 4th tick): think through one full Upkeep period.
    for (let i = 0; i < 4; i++) {
      botThink(free.g, free.a, free.rng, 0.6)
      botThink(look.g, look.a, look.rng, 0.6)
      if (i < 3) {
        free.g.step()
        look.g.step()
      }
    }
    const f = free.a.input.cmd
    const l = look.a.input.cmd
    expect(Math.abs(wrap(l.yaw - f.yaw))).toBeGreaterThan(1) // the view moved
    expect(Math.abs(wrap(walkDir(l) - walkDir(f)))).toBeLessThan(0.5) // the walk did not
  })
  it('seam off: at real cadence the view turns toward the spot and the walk is re-derived at the next Update', () => {
    cadenceReset()
    const free = make()
    const look = make()
    warm(free, 30)
    warm(look, 30)
    const here = look.a.move.pos
    const rad = ((look.a.input.cmd.yaw + 180) * Math.PI) / 180
    const spot: Vec3 = [here[0] + Math.cos(rad) * 300, here[1] + Math.sin(rad) * 300, here[2]]
    const yaw0 = look.a.input.cmd.yaw
    lookAtSpot(look.a, spot, look.g.tick, 120)
    let lastFull = botMemOf(look.a)?.cad?.nextFull
    let moved = false
    let walkAtUpdate = Number.NaN
    for (let i = 0; i < 24; i++) {
      botThink(free.g, free.a, free.rng, 0.6)
      botThink(look.g, look.a, look.rng, 0.6)
      if (Math.abs(wrap(look.a.input.cmd.yaw - yaw0)) > 1) moved = true
      const nf = botMemOf(look.a)?.cad?.nextFull
      if (nf !== lastFull)
        walkAtUpdate = Math.abs(wrap(walkDir(look.a.input.cmd) - walkDir(free.a.input.cmd)))
      lastFull = nf
      free.g.step()
      look.g.step()
    }
    expect(moved).toBe(true)
    // Between Updates the held command walks relative to the turning view (source ExecuteCommand); at an Update it is re-derived.
    expect(walkAtUpdate).toBeLessThan(30)
  })
  it('keeps turning until it faces the spot, then lets go', () => {
    const w = make()
    warm(w, 30)
    const here = w.a.move.pos
    const rad = ((w.a.input.cmd.yaw + 150) * Math.PI) / 180
    const spot: Vec3 = [here[0] + Math.cos(rad) * 300, here[1] + Math.sin(rad) * 300, here[2]]
    lookAtSpot(w.a, spot, w.g.tick, 600)
    let faced = -1
    for (let t = 0; t < 120; t++) {
      botThink(w.g, w.a, w.rng, 0.6)
      w.g.step()
      const p = w.a.move.pos
      const want = (Math.atan2(spot[1] - p[1], spot[0] - p[0]) * 180) / Math.PI
      if (faced < 0 && Math.abs(wrap(w.a.input.cmd.yaw - want)) < 6) faced = t
    }
    expect(faced).toBeGreaterThan(0)
    expect(faced).toBeLessThan(130) // 150 degrees at about 1.3 degrees a tick
  })
  it('an enemy in view wins: the view stays on him, not on the spot', () => {
    const w = make(true)
    const b = w.g.players.get(2) as Player
    b.move.pos = [-1540.68, 455, 224.03] // straight along +y, in sight
    w.a.move.yaw = 90 // facing him: sight is a view cone
    botThink(w.g, w.a, w.rng, 0.6)
    lookAtSpot(w.a, [-1540.68, -300, 224.03], w.g.tick, 600) // the other way
    for (let t = 0; t < 120; t++) {
      b.health = 100000 // stays alive and in sight
      b.move.pos = [-1540.68, 455, 224.03]
      botThink(w.g, w.a, w.rng, 0.6)
      w.g.step()
    }
    expect(b.alive).toBe(true)
    expect(Math.abs(wrap(w.a.input.cmd.yaw - 90))).toBeLessThan(25)
  })
  it('a bot that dies forgets the look', () => {
    const w = make()
    warm(w, 5)
    lookAtSpot(w.a, [0, 0, 0], w.g.tick, 600)
    expect(botMemOf(w.a)?.look.spot).not.toBeNull()
    w.a.alive = false
    botThink(w.g, w.a, w.rng, 0.6)
    expect(botMemOf(w.a)?.look.spot).toBeNull()
  })
})
