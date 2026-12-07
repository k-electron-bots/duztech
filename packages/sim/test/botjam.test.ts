import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { senseOf } from '../src/botsense'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { type NavNode, navFor } from '../src/nav'
import { Rng } from '../src/rng'
import {
  JAM_BACK_TICKS,
  JAM_DETECT_TICKS,
  JAM_SIDE_TICKS,
  JAM_SPEED,
  JAM_STRIKE_WINDOW,
  jamStep,
  newJam,
} from '../src/botjam'

/** Feed `n` ticks of "pushing forward, standing still, a player in the way". */
const pushed = (j: ReturnType<typeof newJam>, from: number, n: number) => {
  let o = jamStep(j, from, true, 0, true)
  for (let t = from + 1; t < from + n; t++) o = jamStep(j, t, true, 0, true)
  return o
}

describe('body-block unstick', () => {
  it('pins the [U] constants (0.3 s detect, 0.6 s sidestep, 0.4 s back-off)', () => {
    expect([JAM_DETECT_TICKS, JAM_SIDE_TICKS, JAM_BACK_TICKS]).toEqual([30, 60, 40])
  })
  it('does nothing until the bot has been pushed for JAM_DETECT_TICKS ticks', () => {
    const j = newJam()
    const o = pushed(j, 0, JAM_DETECT_TICKS - 1)
    expect(o).toEqual({ side: 0, forward: null, replan: false })
  })
  it('steps to its own right after JAM_DETECT_TICKS ticks, for JAM_SIDE_TICKS ticks, without pushing', () => {
    const j = newJam()
    const o = pushed(j, 0, JAM_DETECT_TICKS)
    // forward 0, not null: the sidestep steps purely sideways. A step that keeps the push grinds hulls along
    // the pile-mate and the knot never separates (B4c jam investigation, 6v6 seed 13: 17.8% jammed windows).
    expect(o).toEqual({ side: 1, forward: 0, replan: false })
    expect(jamStep(j, JAM_DETECT_TICKS + JAM_SIDE_TICKS - 2, true, 0, true).side).toBe(1)
    expect(jamStep(j, JAM_DETECT_TICKS - 1 + JAM_SIDE_TICKS, false, 100, false).side).toBe(0)
  })
  it('a bot that is moving, not pushing, or has nobody close resets the count', () => {
    for (const [push, speed, near] of [
      [true, JAM_SPEED, true],
      [false, 0, true],
      [true, 0, false],
    ] as const) {
      const j = newJam()
      pushed(j, 0, JAM_DETECT_TICKS - 1)
      jamStep(j, JAM_DETECT_TICKS, push, speed, near)
      expect(jamStep(j, JAM_DETECT_TICKS + 1, true, 0, true).side).toBe(0)
    }
  })
  it('blocked again inside JAM_STRIKE_WINDOW: backs off for JAM_BACK_TICKS, then asks for a new route', () => {
    const j = newJam()
    pushed(j, 0, JAM_DETECT_TICKS)
    const t0 = JAM_DETECT_TICKS + JAM_SIDE_TICKS
    const o = pushed(j, t0, JAM_DETECT_TICKS)
    expect(o.forward).toBe(-1)
    expect(o.side).toBe(1)
    expect(o.replan).toBe(false)
    const end = t0 + JAM_DETECT_TICKS - 1 + JAM_BACK_TICKS
    expect(jamStep(j, end - 1, true, 0, true).forward).toBe(-1)
    expect(jamStep(j, end, true, 0, true)).toEqual({ side: 0, forward: null, replan: true })
    expect(jamStep(j, end + 1, true, 0, true).replan).toBe(false)
  })
  it('a block long after the last one is a first strike again', () => {
    const j = newJam()
    pushed(j, 0, JAM_DETECT_TICKS)
    const o = pushed(j, JAM_STRIKE_WINDOW + 500, JAM_DETECT_TICKS)
    expect(o).toEqual({ side: 1, forward: 0, replan: false })
  })

  describe('wired into the bot', () => {
    // Who pushes where and which phase follows is decision logic called without advancing the clock: every call is a full Update (test seam).
    // The last test runs at real cadence with the clock advancing.
    beforeEach(() => cadenceEveryFrame())
    afterEach(() => cadenceReset())
    // Two armed bots 20u apart on open floor, one hunting a far clue. Game ticks are not advanced: the bot stands still
    // and pushes forward into the other for as long as botThink is called.
    const setup = () => {
      const map = loadArena()
      const g = navFor(map)
      const game = new Game(map, 3)
      game.awaitingStart = false
      const a = game.addPlayer(1, 'a', 'T', true)
      const b = game.addPlayer(2, 'b', 'T', true)
      game.step()
      a.guns[1] = newGun('ak47')
      b.guns[1] = newGun('ak47')
      const [x, y, z] = (g.nodes[0] as NavNode).pos
      a.move.pos.splice(0, 3, x, y, z)
      a.move.onGround = true
      b.move.pos.splice(0, 3, x + 20, y, z)
      const far = (g.nodes[900] as NavNode).pos
      senseOf(a).heard = { pos: [far[0], far[1], far[2]], tick: game.tick, priority: 0 }
      return { game, a }
    }
    it('a bot pushing into a player on its route starts a sidestep', () => {
      const { game, a } = setup()
      const rng = new Rng(1)
      for (let i = 0; i < 40; i++) botThink(game, a, rng, 0.6)
      expect(botMemOf(a)?.jam.phase).toBe('side')
      expect(a.input.cmd.side).toBe(1) // the sidestep reaches the command
    })
    it('a sidestep does not walk the bot off a lip', () => {
      const { game, a } = setup()
      a.move.pos.splice(0, 3, -2698, -276, 224) // the plateau lip, floor ends about 6u to the right
      const b = game.players.get(2)
      b?.move.pos.splice(0, 3, -2698 + 20, -276, 224)
      const rng = new Rng(1)
      for (let i = 0; i < 80; i++) botThink(game, a, rng, 0.6)
      expect(botMemOf(a)?.jam.phase).toBe('side')
      expect(a.input.cmd.side).not.toBe(1)
    })
    it('a bot that backs off drops its route and plans a new one', () => {
      const { game, a } = setup()
      const rng = new Rng(1)
      let seen = false
      let prev = ''
      for (let i = 0; i < 400 && !seen; i++) {
        botThink(game, a, rng, 0.6)
        const mm = botMemOf(a)
        if (!mm) throw new Error('no mem')
        if (prev === 'back' && mm.jam.phase === 'none')
          seen = mm.roam.agent === null && mm.roam.target === -1
        prev = mm.jam.phase
        game.tick += 1 // the sim clock runs; the bot stays put
      }
      expect(seen).toBe(true)
    })
    it('not while a jump edge is in flight', () => {
      const { game, a } = setup()
      const rng = new Rng(1)
      for (let i = 0; i < 40; i++) {
        const ag = botMemOf(a)?.roam.agent
        if (ag) ag.f.jt = 10
        botThink(game, a, rng, 0.6)
      }
      expect(botMemOf(a)?.jam.phase).toBe('none')
    })
    it('a death clears the jam state', () => {
      const { game, a } = setup()
      const rng = new Rng(1)
      for (let i = 0; i < 40; i++) botThink(game, a, rng, 0.6)
      expect(botMemOf(a)?.jam.phase).toBe('side')
      a.alive = false
      botThink(game, a, rng, 0.6)
      expect(botMemOf(a)?.jam.phase).toBe('none')
    })
    it('seam off: at real cadence, with the clock running, a bot pushing into a player starts a sidestep', () => {
      cadenceReset()
      const { game, a } = setup()
      const rng = new Rng(1)
      let side = false
      for (let i = 0; i < 400 && !side; i++) {
        botThink(game, a, rng, 0.6)
        side = botMemOf(a)?.jam.phase === 'side'
        game.tick += 1
      }
      expect(side).toBe(true)
    })
  })
})
