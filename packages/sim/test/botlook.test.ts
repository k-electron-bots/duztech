import { describe, expect, it } from 'vitest'
import { botThink, lookAtSpot } from '../src/bot'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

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
  const make = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    const a = g.players.get(1) as Player
    a.guns[1] = a.guns[1] ?? ({} as never) // armed, so it roams instead of fetching a pickup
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
    botThink(free.g, free.a, free.rng, 0.6)
    botThink(look.g, look.a, look.rng, 0.6)
    const f = free.a.input.cmd
    const l = look.a.input.cmd
    expect(Math.abs(wrap(l.yaw - f.yaw))).toBeGreaterThan(1) // the view moved
    expect(Math.abs(wrap(walkDir(l) - walkDir(f)))).toBeLessThan(0.5) // the walk did not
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
    expect(faced).toBeLessThan(60)
  })
})
