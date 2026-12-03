import { describe, expect, it } from 'vitest'
import { Game, type Player, type PlayerInput } from '../src/game'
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

  it('AWP: no zoom for 100 ticks, zoom allowed at +100', () => {
    const g = newGun('awp')
    deployGun(g, 1000)
    secondaryAttack(g, 1099)
    expect(g.scoped).toBe(0)
    secondaryAttack(g, 1100)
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

  it('USP deploy does not touch its accuracy', () => {
    const g = newGun('usp')
    g.acc = 0.7
    deployGun(g, 1000)
    expect(g.acc).toBe(0.7)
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
    g.pickupTaken.fill(false)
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
})
