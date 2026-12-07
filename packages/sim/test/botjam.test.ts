import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { senseOf } from '../src/botsense'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { type NavNode, floorProbe, navFor } from '../src/nav'
import { parseOracleNav, strictlyInsideArea } from '../src/oraclenav'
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
    // Anchored to oracle data, not node indices or hunt-draw geometry (judge: anchors from area ids; re-cuts
    // renumber the graph, and the hunt draw is emergent). Base: the node strictly inside oracle area 1
    // (aim_duztec.nav, box (-2400,50,224)-(-1150,925,224), the north deck) nearest the box centre with floor in
    // every direction at 60u, so the sidestep the jam guard probes (30u and 60u along the step) is safe whichever
    // way the route faces. The heard clue is the strictly-inside area-1 node farthest from base, aged 0.6 s: past
    // every skill's reaction (0.45 s at skill 0), well inside the 6 s clue TTL, so the clue, not the hunt draw,
    // drives the route from tick one. Same area always links, so the route exists in every re-cut. The blocker
    // stands 20u ahead on the route line. Game ticks are not advanced: the bot stands still and pushes forward
    // into the other for as long as botThink is called.
    const areas = parseOracleNav(
      new Uint8Array(readFileSync(new URL('./fixtures/oracle/nav-hiding-spots/aim_duztec.nav', import.meta.url))),
    )
    const oracleArea = (id: number) => {
      const a = areas.find((x) => x.id === id)
      if (!a) throw new Error(`no oracle area ${id}`)
      return a
    }
    const insideNodes = (g: { nodes: NavNode[] }, id: number) =>
      g.nodes.filter((n) => strictlyInsideArea(oracleArea(id), n.pos))
    const setup = () => {
      const map = loadArena()
      const g = navFor(map)
      const probe = floorProbe(map)
      const a1 = oracleArea(1)
      const cx = (a1.lo[0] + a1.hi[0]) / 2
      const cy = (a1.lo[1] + a1.hi[1]) / 2
      const open = insideNodes(g, 1).filter((n) => {
        for (let k = 0; k < 16; k++) {
          const ang = (k * Math.PI) / 8
          if (!probe(n.pos[0] + Math.cos(ang) * 60, n.pos[1] + Math.sin(ang) * 60, n.pos[2])) return false
        }
        return true
      })
      const base = open.sort(
        (p, q) => Math.hypot(p.pos[0] - cx, p.pos[1] - cy) - Math.hypot(q.pos[0] - cx, q.pos[1] - cy) || p.id - q.id,
      )[0]
      if (!base) throw new Error('no open-floor node inside oracle area 1')
      const far = insideNodes(g, 1).sort(
        (p, q) =>
          Math.hypot(q.pos[0] - base.pos[0], q.pos[1] - base.pos[1]) -
            Math.hypot(p.pos[0] - base.pos[0], p.pos[1] - base.pos[1]) || p.id - q.id,
      )[0]
      if (!far) throw new Error('no far heard node inside oracle area 1')
      const game = new Game(map, 3)
      game.awaitingStart = false
      const a = game.addPlayer(1, 'a', 'T', true)
      const b = game.addPlayer(2, 'b', 'T', true)
      game.step()
      a.guns[1] = newGun('ak47')
      b.guns[1] = newGun('ak47')
      a.move.pos.splice(0, 3, base.pos[0], base.pos[1], base.pos[2])
      a.move.onGround = true
      const ux = far.pos[0] - base.pos[0]
      const uy = far.pos[1] - base.pos[1]
      const ul = Math.hypot(ux, uy)
      b.move.pos.splice(0, 3, base.pos[0] + (ux / ul) * 20, base.pos[1] + (uy / ul) * 20, base.pos[2])
      senseOf(a).heard = { pos: [far.pos[0], far.pos[1], far.pos[2]], tick: game.tick - 60, priority: 0 }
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
      // Oracle area 491 (aim_duztec.nav, box (-2125,-775,-32)-(-2075,-650,0), the west bank's upper lane) ends at
      // a drop to the west: the floor probe the jam guard uses fails 30u west of its nodes. The bot stands on the
      // northernmost strictly-inside node with that drop and faces south along the lane (the oracle links area 491
      // to its south neighbour 490, and the heard clue sits at 490's southernmost strictly-inside node), so the
      // sidestep steps right, west, over the drop. The blocker stands 20u ahead on the route line.
      const g = navFor(game.map)
      const probe = floorProbe(game.map)
      const lip = insideNodes(g, 491)
        .filter((n) => !probe(n.pos[0] - 30, n.pos[1], n.pos[2]))
        .sort((p, q) => q.pos[1] - p.pos[1] || p.id - q.id)[0]
      const south = insideNodes(g, 490).sort((p, q) => p.pos[1] - q.pos[1] || p.id - q.id)[0]
      if (!lip || !south) throw new Error('no west-drop lip inside oracle area 491')
      a.move.pos.splice(0, 3, lip.pos[0], lip.pos[1], lip.pos[2])
      const b = game.players.get(2)
      b?.move.pos.splice(0, 3, lip.pos[0], lip.pos[1] - 20, lip.pos[2])
      senseOf(a).heard = { pos: [south.pos[0], south.pos[1], south.pos[2]], tick: game.tick - 60, priority: 0 }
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
  })
})
