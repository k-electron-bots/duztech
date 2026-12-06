import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { floorRingClear } from '../src/botnav'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

/**
 * The stuck monitor is reset while attacking [R]: cs_bot_attack.cpp OnEnter :47, OnUpdate :158-159 ("can't be stuck while
 * attacking"), OnExit :573. A bot that sees its enemy is never stuck, so the stuck wiggle never overrides an attack command.
 */
function open() {
  const g = new Game(loadArena(), 3)
  g.awaitingStart = false
  const me = g.addPlayer(1, 'a', 'T', true)
  const foe = g.addPlayer(101, 'b', 'CT', true)
  const rng = new Rng(1)
  for (let t = 0; t < 4000; t++) {
    botThink(g, me, rng, 0.6)
    g.step()
    const m = botMemOf(me)
    if (m?.roam.agent && m.roam.agent.f.jt < 0 && me.move.onGround && floorRingClear(m.roam.probe, me.move.pos)) {
      m.around.nextGlance = 1e9
      m.look.spot = null
      m.look.ret = false
      return { g, me, foe, rng, m }
    }
  }
  throw new Error('no open spot')
}
const force = (m: NonNullable<ReturnType<typeof botMemOf>>) => {
  m.stuck.stuck = true
  m.stuck.dir = 3
  m.stuck.dirUntil = 1e9
  m.stuck.jumpAt = 1e9
  m.stuck.spot = [1e6, 1e6, 0]
}
/** Put the enemy 250u away along the first of 16 headings with a clear line to the bot's eye. */
function placeFoe(g: Game, me: ReturnType<typeof open>['me'], foe: ReturnType<typeof open>['foe']) {
  const eye = g.eyePos(me)
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8
    const pos: [number, number, number] = [me.move.pos[0] + Math.cos(a) * 250, me.move.pos[1] + Math.sin(a) * 250, me.move.pos[2]]
    const to = [pos[0] - eye[0], pos[1] - eye[1], pos[2] + 48 - eye[2]] as const
    const d = Math.hypot(to[0], to[1], to[2])
    if (g.map.world.raycast(eye, [to[0] / d, to[1] / d, to[2] / d], d) >= d - 1) {
      foe.move.pos = pos
      return true
    }
  }
  return false
}

describe('stuck monitor while attacking [R]', () => {
  it('a bot that sees its enemy has its stuck flag cleared and takes no wiggle', () => {
    const { g, me, foe, rng, m } = open()
    expect(placeFoe(g, me, foe)).toBe(true)
    for (let t = 0; t < 400 && !m.wasEngaging; t++) {
      botThink(g, me, rng, 0.6)
      g.step()
    }
    expect(m.wasEngaging).toBe(true)
    force(m)
    g.tick = Math.ceil((g.tick + 1) / 10) * 10 + 1
    botThink(g, me, rng, 0.6)
    expect(m.wasEngaging).toBe(true)
    expect(m.stuck.stuck).toBe(false)
  })
  it('a bot that is not attacking keeps its stuck flag (the wiggle still runs there)', () => {
    const { g, me, rng, m } = open()
    expect(m.wasEngaging).toBe(false)
    force(m)
    g.tick = Math.ceil((g.tick + 1) / 10) * 10 + 1
    botThink(g, me, rng, 0.6)
    expect(m.wasEngaging).toBe(false)
    expect(m.stuck.stuck).toBe(true)
  })
})
