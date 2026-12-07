import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { botMemOf, botThink, lookAtSpot } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'
import { noticeAlways } from '../src/botnoticable'

// Decision-logic breadth: every tick is a full Update (test seam).
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Sight is a view cone [R]: FInViewCone is a 2D test, dot(forward, toTarget) > 0.5, so +-60 degrees. A bot that is
// not looking at an enemy does not see him, and an enemy it already fights stays seen (the reference checks line of
// sight only for the current enemy).
describe('a bot sees only inside its view cone', () => {
  const map = loadArena()
  const world = map.world
  const make = () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    a.input.cmd = { ...a.input.cmd, yaw: 90 }
    a.move.yaw = 90
    return { g, a, b }
  }
  const clear = (a: Player, at: Vec3) => {
    const eye: Vec3 = [a.move.pos[0], a.move.pos[1], a.move.pos[2] + 64]
    const d = Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] + 48 - eye[2])
    return (
      world.raycast(
        eye,
        [(at[0] - eye[0]) / d, (at[1] - eye[1]) / d, (at[2] + 48 - eye[2]) / d],
        d,
      ) >=
      d - 1
    )
  }
  /** A spot with a clear line of sight at `offDeg` from the bot's view along +y (yaw 90). */
  const spotAt = (a: Player, offDeg: number): Vec3 | null => {
    for (const dist of [300, 400, 250, 500, 200]) {
      const r = ((90 + offDeg) * Math.PI) / 180
      const at: Vec3 = [
        a.move.pos[0] + Math.cos(r) * dist,
        a.move.pos[1] + Math.sin(r) * dist,
        a.move.pos[2],
      ]
      if (clear(a, at)) return at
    }
    return null
  }
  const engaged = (offDeg: number): boolean | null => {
    const { g, a, b } = make()
    const at = spotAt(a, offDeg)
    if (!at) return null
    b.move.pos = at
    botThink(g, a, new Rng(1), 0.6)
    return botMemOf(a)?.lastFoe === b
  }
  it('seam off: at real cadence the enemy straight ahead is engaged within one Update period, one 180 degrees off never is', () => {
    cadenceReset()
    const run = (off: number): boolean | null => {
      const { g, a, b } = make()
      const at = spotAt(a, off)
      if (!at) return null
      b.move.pos = at
      b.health = 100000
      const rng = new Rng(1)
      let saw = false
      for (let i = 0; i < 13; i++) {
        botThink(g, a, rng, 0.6)
        if (botMemOf(a)?.lastFoe === b) saw = true
        g.step()
      }
      return saw
    }
    expect(run(0)).toBe(true)
    const behind = run(180)
    if (behind !== null) expect(behind).toBe(false)
  })
  it('sees an enemy straight ahead and 50 degrees off', () => {
    expect(engaged(0)).toBe(true)
    expect(engaged(50)).toBe(true)
  })
  it('does not see one 70 degrees off, to the side, or behind, though the line is clear', () => {
    let tested = 0
    for (const off of [70, -70, 90, -90, 135, -135, 180]) {
      const e = engaged(off)
      if (e === null) continue
      tested++
      expect(e).toBe(false)
    }
    expect(tested).toBeGreaterThan(2)
  })
  it('keeps seeing the enemy it already fights after turning away, while the line is clear [R]', () => {
    const { g, a, b } = make()
    const at = spotAt(a, 0)
    if (!at) throw new Error('no spot')
    b.move.pos = at
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.lastFoe).toBe(b)
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    a.move.yaw = 270 // looking away
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.wasEngaging).toBe(true)
  })
  it('a glance turns the view but not the way the bot walks', () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T', true)
    g.step()
    a.guns[1] = a.guns[1] ?? ({} as never)
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    const rng = new Rng(3)
    const dir = (p: Player) => {
      const r = (p.input.cmd.yaw * Math.PI) / 180
      const f = p.input.cmd.forward
      const sd = p.input.cmd.side
      return Math.atan2(Math.sin(r) * f - Math.cos(r) * sd, Math.cos(r) * f + Math.sin(r) * sd)
    }
    let glancing = 0
    let apart = 0
    for (let t = 0; t < 1500; t++) {
      botThink(g, a, rng, 0.6)
      const looking = botMemOf(a)?.look.spot != null
      if (a.input.cmd.forward !== 0 || a.input.cmd.side !== 0) {
        const d = dir(a)
        if (looking) {
          glancing++
          const viewVsWalk = Math.abs(
            (((((d * 180) / Math.PI - a.input.cmd.yaw + 540) % 360) + 360) % 360) - 180,
          )
          if (viewVsWalk > 20) apart++
        }
      }
      g.step()
    }
    expect(apart).toBeGreaterThan(5) // the view really did turn away from the walk
    expect(glancing).toBeGreaterThan(20)
  })
  it('does not glance while fighting: the view stays on the enemy', () => {
    const { g, a, b } = make()
    const at = spotAt(a, 0)
    if (!at) throw new Error('no spot')
    b.move.pos = at
    botThink(g, a, new Rng(0), 0.6)
    lookAtSpot(a, [-1540.68, -300, 224.03], g.tick, 600) // a look is running when the fight starts
    for (let t = 0; t < 200; t++) {
      b.health = 100000
      b.move.pos = at
      botThink(g, a, new Rng(t), 0.6)
      const mm = botMemOf(a)
      if (mm) mm.around.nextGlance = 0 // a glance is due every tick
      expect(botMemOf(a)?.look.spot ?? null).toBeNull()
      g.step()
    }
  })
  it('only the enemy it is fighting is exempt: a second enemy behind is not seen', () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.addPlayer(2, 'b', 'CT', false)
    g.addPlayer(3, 'c', 'CT', false)
    g.step()
    const a = g.players.get(1) as Player
    const b = g.players.get(2) as Player
    const c = g.players.get(3) as Player
    a.move.pos = [-1540.68, 35, 224.03]
    a.move.onGround = true
    a.move.yaw = 90
    const front = spotAt(a, 0)
    const back = spotAt(a, 180)
    if (!front || !back) throw new Error('no spots')
    b.move.pos = front
    c.move.pos = [-2900, 900, 224]
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.lastFoe).toBe(b)
    // He steps out of the way; the view turns away, and a second enemy now stands behind.
    b.move.pos = [-2900, 900, 224]
    c.move.pos = back
    a.move.yaw = 90
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.lastFoe).not.toBe(c)
  })
  it('an enemy it no longer fights is not exempt: after losing him, he behind is unseen', () => {
    const { g, a, b } = make()
    const front = spotAt(a, 0)
    const back = spotAt(a, 180)
    if (!front || !back) throw new Error('no spots')
    b.move.pos = front
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    b.move.pos = [-2900, 900, 224] // out of sight: the fight ends
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.wasEngaging).toBe(false)
    b.move.pos = back
    a.move.yaw = 90
    botThink(g, a, new Rng(1), 0.6)
    expect(botMemOf(a)?.wasEngaging).toBe(false)
  })
})
