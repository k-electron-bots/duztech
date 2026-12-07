import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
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
import { noticeAlways } from '../src/botnoticable'

// Single-call fixtures: every tick is a full Update frame (test seam, later frames run the real cadence).
beforeEach(() => cadenceEveryFrame())
afterEach(() => cadenceReset())

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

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
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      a.move.yaw = a.input.cmd.yaw
    }
    expect(botMemOf(a)?.held).not.toBeNull() // self-coverage: Upkeep ran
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

// Wiring pins (reviewer): each test drives botThink and fails if one wiring line in bot.ts is removed or off by one.
function memOf(g: Game, a: Player, rng: Rng, prof: ReturnType<typeof make>['prof']) {
  botThink(g, a, rng, prof) // creates the memory
  const m = botMemOf(a)
  if (!m) throw new Error('no mem')
  return m
}
describe('aim lead: own velocity', () => {
  function yawWith(own: Vec3) {
    const { g, a, b, prof, rng } = make(0.6, 'm4a1')
    g.tick = 3000
    for (let i = 0; i < 120; i++) {
      place(b, a, 300)
      b.move.vel = [0, 0, 0]
      a.move.vel = own
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      a.move.yaw = a.input.cmd.yaw
    }
    return a.input.cmd.yaw
  }
  it('our own velocity is subtracted: running +x at 300 shifts the aim spot -30u in x (about +5.7 deg of yaw)', () => {
    const d = yawWith([300, 0, 0]) - yawWith([0, 0, 0])
    expect(d).toBeGreaterThan(4.5)
    expect(d).toBeLessThan(7)
  })
})

describe('AWP wiring through botThink', () => {
  const fires = (
    setup: (m: ReturnType<typeof botMemOf>, tick: number) => void,
    level = 1,
    d = 800,
  ) => {
    const { g, a, b, gun, prof, rng } = make(0.6)
    gun.scoped = level
    place(b, a, d)
    g.tick = 3000
    const m = memOf(g, a, rng, prof)
    let fired = false
    for (let i = 0; i < 300 && !fired; i++) {
      g.tick++
      place(b, a, d)
      a.move.vel = [0, 0, 0]
      if (m) setup(m, g.tick)
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      if (a.input.fire) fired = true
    }
    return fired
  }
  it('the scope wait is exactly 0.2 s + reaction time (40 ticks here): 39 ticks since the scope blocks, 40 does not', () => {
    expect(
      fires((m, t) => {
        if (m) m.scopeAt = t - 39
      }),
    ).toBe(false)
    expect(
      fires((m, t) => {
        if (m) m.scopeAt = t - 40
      }),
    ).toBe(true)
  })
  it('a pending AWP rezoom (resumeScope) holds fire and keeps restarting the wait', () => {
    const run = (resume: number) => {
      const { g, a, b, gun, prof, rng } = make(0.6)
      gun.scoped = 1
      gun.resumeScope = resume
      place(b, a, 800)
      g.tick = 3000
      memOf(g, a, rng, prof)
      let fired = false
      for (let i = 0; i < 300 && !fired; i++) {
        g.tick++
        place(b, a, 800)
        botThink(g, a, rng, prof)
        g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
        if (a.input.fire) fired = true
      }
      return fired
    }
    expect(run(1)).toBe(false)
    expect(run(0)).toBe(true)
  })
  it('seam off: at real cadence the AWP bot at 800u scopes within a few Updates (low zoom), and does not press when already zoomed past the need', () => {
    cadenceReset()
    const run = (scoped: number) => {
      const { g, a, b, gun, prof, rng } = make(0.6)
      gun.scoped = scoped
      place(b, a, 800)
      g.tick = 3000
      let pressed = false
      for (let i = 0; i < 4 * 12; i++) {
        g.tick++
        place(b, a, 800)
        botThink(g, a, rng, prof)
        if (a.input.scope) pressed = true
      }
      return pressed
    }
    expect(run(0)).toBe(true)
    expect(run(2)).toBe(false)
  })
  it('scoping presses attack2 on alternate ticks (a press edge), and not at all when already zoomed past the need', () => {
    const { g, a, b, prof, rng } = make(0.6)
    place(b, a, 800)
    g.tick = 3000
    const seq: boolean[] = []
    for (let i = 0; i < 40; i++) {
      g.tick++
      place(b, a, 800)
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      seq.push(a.input.scope)
    }
    const k = seq.indexOf(true)
    expect(k).toBeGreaterThanOrEqual(0)
    expect(seq.slice(k, k + 4)).toEqual([true, false, true, false])
    // At 800u it wants low zoom; already at high zoom (2) is not the unzoomed state the attack code toggles from.
    const w = make(0.6)
    w.gun.scoped = 2
    place(w.b, w.a, 800)
    w.g.tick = 3000
    let pressed = false
    for (let i = 0; i < 40; i++) {
      w.g.tick++
      place(w.b, w.a, 800)
      botThink(w.g, w.a, w.rng, w.prof)
      if (w.a.input.scope) pressed = true
    }
    expect(pressed).toBe(false)
  })
  it('in range it stands still: no forward, no strafe, no jump (an M4A1 in the same fight moves)', () => {
    const run = (wid: string) => {
      const { g, a, b, prof, rng } = make(0.6, wid)
      place(b, a, 800)
      g.tick = 3000
      const seen = { fwd: false, side: false, jump: false }
      for (let i = 0; i < 300; i++) {
        g.tick++
        place(b, a, 800)
        botThink(g, a, rng, prof)
        g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
        if (a.input.cmd.forward !== 0) seen.fwd = true
        if (a.input.cmd.side !== 0) seen.side = true
        if (a.input.cmd.jump) seen.jump = true
      }
      return seen
    }
    expect(run('awp')).toEqual({ fwd: false, side: false, jump: false })
    const rifle = run('m4a1')
    expect(rifle.fwd || rifle.side).toBe(true)
  })
  it('too close (250u): the pistol swap needs the equip throttle open and pistol ammo (clip or reserve)', () => {
    const swap = (
      setup: (a: Player, m: NonNullable<ReturnType<typeof botMemOf>>, tick: number) => void,
    ) => {
      const { g, a, b, prof, rng } = make(0.6)
      place(b, a, 250)
      g.tick = 3000
      const m = memOf(g, a, rng, prof)
      m.pistolHold = false // the first think already swapped: start the case from a bot holding the AWP
      a.slot = 1
      m.equipAt = -1e9
      setup(a, m, g.tick)
      botThink(g, a, rng, prof)
      return { held: m.pistolHold, stamp: m.equipAt, tick: g.tick }
    }
    expect(
      swap((_a, m, t) => {
        m.equipAt = t - 400
      }).held,
    ).toBe(false) // 4 s: throttled
    expect(
      swap((_a, m, t) => {
        m.equipAt = t - 500
      }).held,
    ).toBe(true)
    const noAmmo = swap((a) => {
      const s = a.guns[2]
      if (s) {
        s.ammo = 0
        s.reserve = 0
      }
    })
    expect(noAmmo.held).toBe(false)
    expect(
      swap((a) => {
        const s = a.guns[2]
        if (s) {
          s.ammo = 0
          s.reserve = 5
        }
      }).held,
    ).toBe(true)
    expect(
      swap((a) => {
        const s = a.guns[2]
        if (s) {
          s.ammo = 5
          s.reserve = 0
        }
      }).held,
    ).toBe(true)
    expect(
      swap((a) => {
        delete a.guns[2]
      }).held,
    ).toBe(false)
    const ok = swap(() => {})
    expect(ok.stamp).toBe(ok.tick) // DoEquip restarts the equip timer
  })
  it('no enemy and no camp spot: an unzoomed sniper presses nothing', () => {
    const { g, a, b, prof, rng } = make(0.6)
    b.alive = false
    g.tick = 3000
    let pressed = false
    for (let i = 0; i < 20; i++) {
      g.tick++
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      if (a.input.scope) pressed = true
    }
    expect(pressed).toBe(false)
  })
  it('range for the too-close and zoom rules is 3D: an enemy 400u above is not too close', () => {
    const { g, a, b, prof, rng } = make(0.6)
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 100, a.move.pos[2] + 400]
    g.tick = 3000
    const m = memOf(g, a, rng, prof)
    for (let i = 0; i < 10; i++) {
      g.tick++
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
    }
    expect(m.pistolHold).toBe(false)
  })
})

describe('aim lead on each axis, both aim paths', () => {
  // Same seed with and without the enemy velocity: only the lead differs. 300 u/s x 0.1 s = 30u at 300u = 5.7 deg.
  function aim(legacy: boolean, rel: Vec3, vel: Vec3, startYaw = 90) {
    const { g, a, b, prof, rng } = make(0.6, 'm4a1')
    a.move.yaw = startYaw
    a.input.cmd = { ...a.input.cmd, yaw: startYaw }
    prof.legacy = legacy
    g.tick = 3000
    for (let i = 0; i < 150; i++) {
      b.move.pos = [a.move.pos[0] + rel[0], a.move.pos[1] + rel[1], a.move.pos[2] + rel[2]]
      b.move.vel = vel
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      a.move.yaw = a.input.cmd.yaw
    }
    return { yaw: a.input.cmd.yaw, pitch: a.input.cmd.pitch }
  }
  for (const legacy of [false, true]) {
    const tag = legacy ? 'legacy path' : 'source-aim path'
    it(`${tag}: x, y and z lead each move the aim by 5.7 deg`, () => {
      const wrapd = (d: number) => ((d + 540) % 360) - 180
      const x0 = aim(legacy, [0, 300, 0], [0, 0, 0])
      const x1 = aim(legacy, [0, 300, 0], [300, 0, 0])
      expect(wrapd(x0.yaw - x1.yaw)).toBeGreaterThan(4.5)
      expect(wrapd(x0.yaw - x1.yaw)).toBeLessThan(7)
      const y0 = aim(legacy, [300, 0, 0], [0, 0, 0], 0)
      const y1 = aim(legacy, [300, 0, 0], [0, 300, 0], 0)
      expect(wrapd(y1.yaw - y0.yaw)).toBeGreaterThan(4.5)
      expect(wrapd(y1.yaw - y0.yaw)).toBeLessThan(7)
      const z0 = aim(legacy, [0, 300, 0], [0, 0, 0])
      const z1 = aim(legacy, [0, 300, 0], [0, 0, 300])
      expect(z0.pitch - z1.pitch).toBeGreaterThan(4.5) // aiming higher is a smaller (negative) pitch
      expect(z0.pitch - z1.pitch).toBeLessThan(7)
    })
  }
})

describe('sniper wiring: unseen enemy, camp and fight state, pre-zoom ray', () => {
  it('an enemy behind a wall (not engaging) does not trigger the scope or the too-close swap', () => {
    const { g, a, b, prof, rng } = make(0.6)
    b.move.pos = [a.move.pos[0], a.move.pos[1] + 1200, a.move.pos[2]] // the wall at 909u is between
    g.tick = 3000
    let pressed = false
    for (let i = 0; i < 20; i++) {
      g.tick++
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      if (a.input.scope) pressed = true
    }
    expect(pressed).toBe(false)
  })
  function camp(opts: {
    hold: boolean
    attacking: boolean
    level: number
    yaw?: number
    pitch?: number
    pitchVel?: number
    vel?: Vec3
    skill?: number
  }) {
    const { g, a, b, gun, prof, rng } = make(opts.skill ?? 0.6)
    b.alive = false
    const yaw = opts.yaw ?? 90
    a.move.yaw = yaw
    gun.scoped = opts.level
    g.tick = 3000
    const m = memOf(g, a, rng, prof)
    m.camp = {
      round: g.freezeUntilTick,
      state: opts.hold ? 'hold' : 'idle',
      node: -1,
      until: 1e9,
    } as never
    let pressed = false
    for (let i = 0; i < 6; i++) {
      g.tick++
      m.scopeSent = false
      a.input.cmd = { ...a.input.cmd, yaw, pitch: opts.pitch ?? 0 }
      a.move.vel = opts.vel ?? [0, 0, 0]
      m.spring.pitchVel = opts.pitchVel ?? 0
      if (opts.attacking) {
        m.fightSince = g.tick
        m.lastEngaged = g.tick
      }
      botThink(g, a, rng, prof)
      g.tick++ // fixture does not step the world; the Upkeep cadence reads the tick
      if (i === 0 && a.input.scope) pressed = true
    }
    return pressed
  }
  it('right after a fight (still attacking) it neither pre-zooms at a camp spot nor unscopes', () => {
    expect(camp({ hold: true, attacking: false, level: 0 })).toBe(true) // control: the pre-zoom press
    expect(camp({ hold: true, attacking: true, level: 0 })).toBe(false)
    expect(camp({ hold: false, attacking: false, level: 1 })).toBe(true) // control: unscope press
    expect(camp({ hold: false, attacking: true, level: 1 })).toBe(false)
  })
  it('pre-zoom needs the bot standing still (speed 20 is moving)', () => {
    expect(camp({ hold: true, attacking: false, level: 0, vel: [20, 0, 0] })).toBe(false)
  })
  it('a clear sight line wants high zoom (range capped at 10000, not at 1400)', () => {
    expect(camp({ hold: true, attacking: false, level: 1, yaw: 0 })).toBe(true) // 1 -> 2
    expect(camp({ hold: true, attacking: false, level: 2, yaw: 0 })).toBe(false)
  })
  it('a view whose look spring still has velocity (10 deg/s pitch, IsViewMoving reads m_lookPitchVel) counts as moving: no zoom in', () => {
    // Valid only at the current VIEW_STILL_DEG_S = 1 deg/s: the source threshold is 100 deg/s (cs_bot_weapon.cpp:185, cs_bot_vision.cpp:456),
    // a ledger row for its own PR after A and B; changing it re-derives the 5 / 0.5 values here.
    // SUPERSEDED: the old pin faked the motion with a 0.05 deg per-tick pitch delta; the source reads the spring velocity. SUPERSEDED: the fixture velocity was 5 deg/s; the Update reads it after that frame's Upkeep damped it (botspring.ts), so 10 deg/s is set to leave > 1 deg/s.
    expect(camp({ hold: true, attacking: false, level: 0, pitchVel: 10 })).toBe(false)
    expect(camp({ hold: true, attacking: false, level: 0, pitchVel: 0.5 })).toBe(true)
  })
  it('death resets the scope memory', () => {
    const { g, a, prof, rng } = make(0.6)
    const m = memOf(g, a, rng, prof)
    m.scopeAt = 12345
    m.scopeSent = true
    a.alive = false
    botThink(g, a, rng, prof)
    expect(m.scopeAt).toBe(-1e9)
    expect(m.scopeSent).toBe(false)
  })
})
