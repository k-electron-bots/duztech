import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import {
  leadVector,
  needsZoomToggle,
  notMoving,
  preZoomToggle,
  scopeWaitTicks,
  sniperTooClose,
  viewMoving,
} from '../src/botsnipe'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// AdjustZoom (cs_bot_weapon.cpp:238-285), attack-state scope wait and sniper min range (states/cs_bot_attack.cpp:309-350),
// pre-zoom (cs_bot_vision.cpp:446-468), fire gate (cs_bot_weapon.cpp:42-48), unscope (cs_bot_update.cpp:590), aim lead
// (cs_bot_update.cpp:50-56, g_flBotCommandInterval = 1/30). [R] source-read.
describe('needsZoomToggle (AdjustZoom)', () => {
  it('a sniper wants no zoom at 300u or less, low zoom up to 1500u, high zoom from 1500u', () => {
    expect(needsZoomToggle(true, 300, 0)).toBe(false)
    expect(needsZoomToggle(true, 300, 1)).toBe(true)
    expect(needsZoomToggle(true, 301, 0)).toBe(true)
    expect(needsZoomToggle(true, 301, 1)).toBe(false)
    expect(needsZoomToggle(true, 301, 2)).toBe(true)
    expect(needsZoomToggle(true, 1499, 1)).toBe(false)
    expect(needsZoomToggle(true, 1499, 2)).toBe(true)
    expect(needsZoomToggle(true, 1500, 1)).toBe(true)
    expect(needsZoomToggle(true, 1500, 2)).toBe(false)
  })
  it('a non-sniper wants no zoom at all', () => {
    expect(needsZoomToggle(false, 800, 0)).toBe(false)
    expect(needsZoomToggle(false, 800, 1)).toBe(true)
  })
})

describe('sniper rules', () => {
  it('too close for a sniper rifle below 310u (strict)', () => {
    expect(sniperTooClose(309.9)).toBe(true)
    expect(sniperTooClose(310)).toBe(false)
  })
  it('waits 0.2 s plus the reaction time after the scope action before firing', () => {
    expect(scopeWaitTicks(0.2)).toBe(40)
    expect(scopeWaitTicks(0)).toBe(20)
    expect(scopeWaitTicks(0.5)).toBe(70)
  })
  it('standing still is a speed below 10 (3D), the view is moving at 1 deg/s or more', () => {
    expect(notMoving([9.9, 0, 0])).toBe(true)
    expect(notMoving([10, 0, 0])).toBe(false)
    expect(notMoving([0, 0, 9.9])).toBe(true)
    expect(notMoving([0, 0, 10])).toBe(false)
    expect(viewMoving(0.99, 0)).toBe(false)
    expect(viewMoving(1, 0)).toBe(true)
    expect(viewMoving(0, -1)).toBe(true)
    expect(viewMoving(-0.99, 0.99)).toBe(false)
  })
})

describe('preZoomToggle', () => {
  it('needs skill above 0.4 and standing still', () => {
    expect(preZoomToggle(0.4, true, false, 800, 0)).toBe(false)
    expect(preZoomToggle(0.41, true, false, 800, 0)).toBe(true)
    expect(preZoomToggle(0.6, false, false, 800, 0)).toBe(false)
  })
  it('zooms for the sight range while the view is still, and out while it turns', () => {
    expect(preZoomToggle(0.6, true, false, 800, 0)).toBe(true) // low wanted
    expect(preZoomToggle(0.6, true, false, 800, 1)).toBe(false)
    expect(preZoomToggle(0.6, true, false, 1500, 1)).toBe(true) // high wanted
    expect(preZoomToggle(0.6, true, false, 300, 1)).toBe(true) // none wanted
    expect(preZoomToggle(0.6, true, true, 800, 1)).toBe(true)
    expect(preZoomToggle(0.6, true, true, 800, 0)).toBe(false)
  })
})

describe('leadVector (fast-target leading)', () => {
  it('none at skill 0.5 or below; above it, (enemy vel - own vel) x (1/30) x 3 = 0.1 s', () => {
    expect(leadVector(0.5, [300, 0, 0], [0, 0, 0])).toEqual([0, 0, 0])
    const a = leadVector(0.51, [300, 0, 0], [0, 0, 0])
    expect(a[0]).toBeCloseTo(30, 9)
    expect(a[1]).toBeCloseTo(0, 9)
    const b = leadVector(0.6, [300, -100, 40], [100, -50, 0])
    expect(b[0]).toBeCloseTo(20, 9)
    expect(b[1]).toBeCloseTo(-5, 9)
    expect(b[2]).toBeCloseTo(4, 9)
  })
})

const map = loadArena()
function make(skill: number, wid = 'awp') {
  const g = new Game(map, 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  const a = g.players.get(1) as Player
  const b = g.players.get(2) as Player
  a.move.pos = [-1540.68, 35, 224.03]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  g.freezeUntilTick = 0
  g.phase = 'live'
  const gun = newGun(wid)
  gun.reserve = 30
  a.guns[1] = gun
  a.slot = 1
  const prof = { skill, aggression: 0.5, reactionTime: 0.2, attackDelay: 0, legacy: false }
  return { g, a, b, gun, prof, rng: new Rng(3) }
}
const place = (b: Player, a: Player, d: number) => {
  b.move.pos = [a.move.pos[0], a.move.pos[1] + d, a.move.pos[2]] as Vec3
}

describe('AWP bot through botThink', () => {
  it('too close (250u): no scope, and it switches to the pistol', () => {
    const { g, a, b, prof, rng } = make(0.6)
    place(b, a, 250)
    let scoped = false
    for (let i = 0; i < 60; i++) {
      botThink(g, a, rng, prof)
      if (a.input.scope) scoped = true
      g.step()
    }
    expect(scoped).toBe(false)
    expect(a.slot).toBe(2)
  })
  it('in range (800u): scopes, and does not fire until 0.2 s + reaction time after the scope action', () => {
    const { g, a, b, gun, prof, rng } = make(0.6)
    place(b, a, 800)
    g.tick = 3000
    let scopeAt = -1
    let fireAt = -1
    let maxScope = 0
    for (let i = 0; i < 400 && fireAt < 0; i++) {
      place(b, a, 800)
      botThink(g, a, rng, prof)
      if (a.input.scope && scopeAt < 0) scopeAt = g.tick
      if (a.input.fire && fireAt < 0) fireAt = g.tick
      g.step()
      maxScope = Math.max(maxScope, gun.scoped)
    }
    expect(scopeAt).toBeGreaterThan(0)
    expect(maxScope).toBe(1) // low zoom at 800u
    expect(fireAt).toBeGreaterThanOrEqual(scopeAt + 40)
  })
  it('a scoped bot with no enemy and not holding a camp spot takes the scope off', () => {
    const { g, a, b, gun, prof, rng } = make(0.6)
    place(b, a, 800)
    b.alive = false
    gun.scoped = 1
    g.tick = 3000
    let off = false
    for (let i = 0; i < 60 && !off; i++) {
      botThink(g, a, rng, prof)
      if (a.input.scope) off = true
      g.step()
    }
    expect(off).toBe(true)
  })
})

describe('aim lead through botThink', () => {
  function yawAfter(skill: number, vel: Vec3) {
    const { g, a, b, prof, rng } = make(skill, 'm4a1')
    place(b, a, 300)
    b.move.vel = vel
    g.tick = 3000
    for (let i = 0; i < 120; i++) {
      place(b, a, 300)
      b.move.vel = vel
      botThink(g, a, rng, prof)
      a.move.yaw = a.input.cmd.yaw
    }
    return a.input.cmd.yaw
  }
  it('skill 0.6 aims ahead of a moving target by 0.1 s of its velocity; skill 0.5 does not', () => {
    const still = yawAfter(0.6, [0, 0, 0])
    const moving = yawAfter(0.6, [300, 0, 0])
    // target 300u ahead moving +x at 300 u/s: 30u of lead, atan(30/300) = 5.7 degrees toward +x (yaw falls from 90)
    expect(still - moving).toBeGreaterThan(4.5)
    expect(still - moving).toBeLessThan(7)
    const s5 = yawAfter(0.5, [0, 0, 0])
    const m5 = yawAfter(0.5, [300, 0, 0])
    expect(m5).toBe(s5)
  })
})

describe('AWP fire gate and pre-zoom', () => {
  it('a moving sniper does not fire; standing still it does (speed 10 is moving)', () => {
    const fire = (vel: Vec3) => {
      const { g, a, b, gun, prof, rng } = make(0.6)
      gun.scoped = 1
      place(b, a, 800)
      g.tick = 3000
      let fired = false
      for (let i = 0; i < 300 && !fired; i++) {
        place(b, a, 800)
        a.move.vel = vel
        botThink(g, a, rng, prof)
        if (a.input.fire) fired = true
        g.tick++
      }
      return fired
    }
    expect(fire([0, 0, 0])).toBe(true)
    expect(fire([9.9, 0, 0])).toBe(true)
    expect(fire([10, 0, 0])).toBe(false)
  })
  function preZoom(skill: number, yaw: number, level: number) {
    const { g, a, b, gun, prof, rng } = make(skill)
    b.alive = false
    a.move.yaw = yaw
    a.input.cmd = { ...a.input.cmd, yaw }
    gun.scoped = level
    g.tick = 3000
    botThink(g, a, rng, prof) // creates the memory
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    m.camp = { round: g.freezeUntilTick, state: 'hold', node: -1, until: 1e9 }
    m.scopeSent = false
    g.tick++
    botThink(g, a, rng, prof)
    return a.input.scope
  }
  it('holding a camp spot, still, it zooms for the sight range (here a clear 10000u: high zoom)', () => {
    expect(preZoom(0.6, 90, 0)).toBe(true)
    expect(preZoom(0.6, 90, 1)).toBe(true)
    expect(preZoom(0.6, 90, 2)).toBe(false)
  })
  it('a low-skill bot does not pre-zoom: 0.4 no, 0.41 yes', () => {
    expect(preZoom(0.4, 90, 0)).toBe(false)
    expect(preZoom(0.41, 90, 0)).toBe(true)
  })
})
