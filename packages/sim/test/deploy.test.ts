import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player, type PlayerInput } from '../src/game'
import {
  DEFAULT_DEPLOY_TICKS,
  type FireInput,
  GLOCK_DEPLOY_ACCURACY,
  deployGun,
  newGun,
  secondaryAttack,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Issue #39, row 1.25: [R] source-read, rig-blocked. Deploy delay 0.75 s (AWP 1.45 s, scope lock 1.0 s).
const rng = new Rng(1)
const fire = (tick: number): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: true,
  triggerEdge: true,
  rng,
})

describe('deployGun (pure)', () => {
  it('constants: 75 ticks default', () => {
    expect(DEFAULT_DEPLOY_TICKS).toBe(75)
    expect(GLOCK_DEPLOY_ACCURACY).toBe(0.9)
  })

  it.each(['glock18', 'usp', 'm4a1'])(
    '%s: fire refused for 75 ticks, allowed at exactly +75',
    (id) => {
      const g = newGun(id)
      deployGun(g, 1000)
      expect(tryFire(g, fire(1074))).toBeNull()
      expect(tryFire(g, fire(1075))).not.toBeNull()
    },
  )

  it('AWP: fire refused for 145 ticks, allowed at +145', () => {
    const g = newGun('awp')
    deployGun(g, 1000)
    expect(tryFire(g, fire(1144))).toBeNull()
    expect(tryFire(g, fire(1145))).not.toBeNull()
  })

  it('AWP: the scope timer is 100 ticks but the player-level gate holds zoom until +145', () => {
    const g = newGun('awp')
    deployGun(g, 1000)
    expect(g.nextSecondaryTick).toBe(1100)
    secondaryAttack(g, 1100)
    expect(g.scoped).toBe(0)
    secondaryAttack(g, 1144)
    expect(g.scoped).toBe(0)
    secondaryAttack(g, 1145)
    expect(g.scoped).toBe(1)
  })

  it('non-AWP guns get no scope lock', () => {
    const g = newGun('usp')
    deployGun(g, 1000)
    expect(g.nextSecondaryTick).toBe(0)
  })

  it('never shortens a longer lock already running', () => {
    const g = newGun('m4a1')
    g.nextFireTick = 5000
    deployGun(g, 1000)
    expect(g.nextFireTick).toBe(5000)
  })

  it('Glock deploy clears burst mode and counters and resets accuracy to 0.9', () => {
    const g = newGun('glock18')
    g.burstMode = true
    g.burstLeft = 2
    g.burstNextTick = 55
    g.acc = 0.61
    deployGun(g, 1000)
    expect([g.burstMode, g.burstLeft, g.burstNextTick, g.acc]).toEqual([false, 0, 0, 0.9])
  })

  it('USP deploy resets its accuracy to the 0.92 init (source Deploy, all modeled pistols; #90 review)', () => {
    const g = newGun('usp')
    g.acc = 0.7
    deployGun(g, 1000)
    expect(g.acc).toBe(0.92)
  })
})

describe('deploy wired into the game', () => {
  const setup = () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    return { g, a }
  }
  const press = (a: Player, over: Partial<PlayerInput>) => {
    a.input = { ...a.input, ...over }
  }

  it('spawn alone (joiner or dead player at a freeze) deploys the sidearm: first fire gate is the spawn tick + 75', () => {
    const { g, a } = setup()
    for (let i = 0; i < 200; i++) g.step()
    g.spawn(a)
    expect(a.guns[2]?.nextFireTick).toBe(g.tick + 75)
  })

  it('round restart redeploys the held weapon: a gun with a short gate gets the full 75', () => {
    const { g, a } = setup()
    const gun = a.guns[2]
    if (!gun) throw new Error('no gun')
    g.startRound()
    expect(a.guns[a.slot]?.nextFireTick).toBe(g.tick + 75)
  })

  it('weapon switch: the new gun cannot fire for 75 ticks, AWP for 145 with a 100 tick scope lock', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('awp')
    press(a, { slot: 1 })
    g.step()
    press(a, { slot: 0 })
    const awp = a.guns[1]
    if (!awp) throw new Error('no awp')
    const t0 = g.tick
    expect(a.slot).toBe(1)
    expect(awp.nextFireTick).toBe(t0 + 145)
    expect(awp.nextSecondaryTick).toBe(t0 + 100)
    press(a, { slot: 2 })
    g.step()
    press(a, { slot: 0 })
    expect(a.guns[2]?.nextFireTick).toBe(g.tick + 75)
  })

  it('pickup deploys the picked-up gun', () => {
    const { g, a } = setup()
    const pk = g.map.pickups.find((p) => p.weapon === 'awp') ?? g.map.pickups[0]
    if (!pk) throw new Error('no pickups')
    a.move.pos = [pk.pos[0], pk.pos[1], pk.pos[2]]
    g.step()
    const picked = a.guns[1]
    expect(picked).toBeDefined()
    expect(picked?.nextFireTick).toBeGreaterThanOrEqual(
      g.tick - 1 + (picked?.weaponId === 'awp' ? 145 : 75),
    )
  })

  it('a Glock in burst mode is deployed by a switch back: burst off', () => {
    const { g, a } = setup()
    const glock = a.guns[2]
    if (!glock) throw new Error('no glock')
    glock.burstMode = true
    press(a, { slot: 3 })
    g.step()
    press(a, { slot: 2 })
    g.step()
    expect(glock.burstMode).toBe(false)
  })

  // The deploy gate is player-level in the reference: it blocks every weapon action, not only firing.
  const tap = (g: Game, a: Player, over: Partial<PlayerInput>): GameEvent[] => {
    press(a, over)
    const ev = g.step()
    press(a, { fire: false, reload: false, scope: false, slot: 0 })
    g.step()
    return ev
  }
  const switchTo = (g: Game, a: Player, slot: number) => {
    press(a, { slot })
    g.step()
    press(a, { slot: 0 })
  }

  it('during deploy: fire refused, reload not started, Glock burst not toggled; right after: all allowed', () => {
    const { g, a } = setup()
    const glock = a.guns[2]
    if (!glock) throw new Error('no glock')
    switchTo(g, a, 3)
    for (let i = 0; i < 100; i++) g.step() // knife deploy over
    glock.ammo -= 1 // reload would be legal
    switchTo(g, a, 2)
    const t0 = g.tick
    expect(a.slot).toBe(2)
    const shots = tap(g, a, { fire: true }).filter((e) => e.t === 'shot')
    expect(shots).toHaveLength(0)
    tap(g, a, { reload: true })
    expect(glock.reloadDoneTick).toBe(0)
    tap(g, a, { scope: true })
    expect(glock.burstMode).toBe(false)
    while (g.tick < t0 + 75) g.step()
    tap(g, a, { scope: true })
    expect(glock.burstMode).toBe(true)
    tap(g, a, { reload: true })
    expect(glock.reloadDoneTick).toBeGreaterThan(0)
  })

  it('during deploy: fire is refused until exactly +75 through Game.step, then a shot is emitted', () => {
    const { g, a } = setup()
    switchTo(g, a, 3)
    for (let i = 0; i < 100; i++) g.step()
    switchTo(g, a, 2)
    const t0 = g.tick
    let firstShot = -1
    for (let i = 0; i < 100 && firstShot < 0; i++) {
      press(a, { fire: i % 2 === 0 })
      for (const e of g.step()) if (e.t === 'shot' && firstShot < 0) firstShot = g.tick - t0
    }
    expect(firstShot).toBeGreaterThanOrEqual(75)
    expect(firstShot).toBeLessThanOrEqual(77)
  })

  it('AWP: zoom refused through the whole 145 tick deploy gate (player-level), allowed after', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('awp')
    switchTo(g, a, 1)
    const awp = a.guns[1]
    if (!awp) throw new Error('no awp')
    const t0 = g.tick
    tap(g, a, { scope: true })
    expect(awp.scoped).toBe(0)
    while (g.tick < t0 + 120) g.step() // past the 100 tick scope timer, inside the 145 player gate
    tap(g, a, { scope: true })
    expect(awp.scoped).toBe(0)
    while (g.tick < t0 + 146) g.step()
    tap(g, a, { scope: true })
    expect(awp.scoped).toBe(1)
  })

  it('M4A1: silencer toggle refused during deploy, allowed after', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    switchTo(g, a, 1)
    const m4 = a.guns[1]
    if (!m4) throw new Error('no m4')
    const t0 = g.tick
    tap(g, a, { scope: true })
    expect(m4.silenced).toBe(false)
    while (g.tick < t0 + 76) g.step()
    tap(g, a, { scope: true })
    expect(m4.silenced).toBe(true)
  })

  it('deploy resets FOV/zoom to 90 on every path', () => {
    const g = newGun('awp')
    g.scoped = 2
    g.resumeScope = 1
    deployGun(g, 10)
    expect([g.scoped, g.resumeScope]).toEqual([0, 0])
    const { g: game, a } = setup()
    const held = newGun('awp')
    held.scoped = 2
    a.guns[1] = held
    a.slot = 1
    game.startRound()
    expect(a.guns[1]?.scoped).toBe(0)
    a.guns[1] = held
    held.scoped = 1
    const gunsBefore = a.guns[1]
    game.spawn(a)
    expect(gunsBefore?.scoped).toBe(1) // old object untouched; the respawn builds fresh guns
    expect(a.guns[2]?.scoped).toBe(0)
  })
})
