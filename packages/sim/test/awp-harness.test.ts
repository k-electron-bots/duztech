import { describe, expect, it } from 'vitest'
import { computeDamage } from '../src/damage'
import { Game } from '../src/game'
import {
  type FireInput,
  currentSpread,
  newGun,
  secondaryAttack,
  startReload,
  tickGun,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { weapon } from '../src/weapons'

/**
 * AWP parity with the stock reference server (harness runs awp1-awp7, 2026-12-03; values as
 * quoted in spec 003 and issue #3). Nothing here is recomputed from the sim.
 *
 * MEASURED damage: scoped fov-40 shot at 512u = 113 (floor(115*0.99^1.024)); independent of zoom.
 * MEASURED: cycle 146 frames, clip 10, reload 2.5 s, unscoped standing spread 0.081.
 * MEASURED zoom: FOV 90 -> 40 -> 10 -> 90, 0.3 s cooldown per toggle; firing zoomed drops to 90 for
 *   the bolt cycle then restores the zoom; reload while zoomed lands on 90; maxspeed 210, 150 zoomed.
 * SOURCE CONSTANT (unmeasurable on the rig: scoped scatter at 1588u is sub-resolution): scoped
 *   stand 0.001, duck 0.0, >10 u/s 0.1, >140 u/s 0.25, air 0.85.
 */
const AWP = weapon('awp')
const none = { armor: 0, helmet: false }

const fire = (g: ReturnType<typeof newGun>, tick: number, o: Partial<FireInput> = {}) =>
  tryFire(g, {
    tick,
    seed: 0,
    speed2d: 0,
    onGround: true,
    ducked: false,
    yaw: 0,
    pitch: 0,
    trigger: true,
    triggerEdge: true,
    rng: new Rng(1),
    ...o,
  })

describe('AWP table and damage', () => {
  it('carries the verified numbers', () => {
    expect([AWP.damage, AWP.rangeMod, AWP.mag, AWP.cycleTicks, AWP.speed, AWP.zoomSpeed]).toEqual([
      115, 0.99, 10, 146, 210, 150,
    ])
    expect(Math.round(AWP.reload * 100)).toBe(250)
    expect([AWP.fire?.range, AWP.fire?.penetration]).toEqual([8192, 3])
  })
  it('113 at 512u (zoom-independent), 115 point blank', () => {
    expect(computeDamage(AWP, 'chest', 512, none).health).toBe(113)
    expect(computeDamage(AWP, 'chest', 0, none).health).toBe(115)
  })
})

describe('AWP cycle and reload', () => {
  it('bolt cycle is 146 frames', () => {
    const g = newGun('awp')
    expect(fire(g, 1000)).not.toBeNull()
    expect(fire(g, 1145)).toBeNull()
    expect(fire(g, 1146)).not.toBeNull()
  })
  it('reload takes 251 ticks and unzooms (float32 countdown: 2.5 s needs 251 frames, oracle session rule)', () => {
    const g = newGun('awp')
    g.ammo = 5
    g.scoped = 2
    expect(startReload(g, 1000)).toBe(true)
    expect(g.scoped).toBe(0)
    expect(g.reloadDoneTick).toBe(1251)
  })
})

describe('AWP zoom', () => {
  it('cycles 90 -> 40 -> 10 -> 90 with a 0.3 s cooldown per toggle', () => {
    const g = newGun('awp')
    secondaryAttack(g, 1000)
    expect(g.scoped).toBe(1) // fov 40
    secondaryAttack(g, 1029)
    expect(g.scoped).toBe(1) // inside the cooldown
    secondaryAttack(g, 1030)
    expect(g.scoped).toBe(2) // fov 10
    secondaryAttack(g, 1060)
    expect(g.scoped).toBe(0) // back to 90
  })
  it('a shot blocks zoom toggling for the whole bolt cycle', () => {
    const g = newGun('awp')
    fire(g, 1000)
    secondaryAttack(g, 1100)
    expect(g.scoped).toBe(0)
    tickGun(g, 1146)
    secondaryAttack(g, 1146)
    expect(g.scoped).toBe(1)
  })
  it('firing zoomed drops to fov 90 for the bolt cycle, then restores the zoom when the cooldown expires', () => {
    for (const zoom of [1, 2]) {
      const g = newGun('awp')
      g.scoped = zoom
      fire(g, 1000)
      expect(g.scoped).toBe(0)
      tickGun(g, 1145)
      expect(g.scoped).toBe(0)
      tickGun(g, 1146)
      expect(g.scoped).toBe(zoom)
    }
  })
  it('recorded awprezoom-20261203: zoom 40, then 10, shot at 10, restores to 10 (not one step back) after 146 frames', () => {
    const g = newGun('awp')
    secondaryAttack(g, 266) // fov 40
    expect(g.scoped).toBe(1)
    secondaryAttack(g, 362) // fov 10
    expect(g.scoped).toBe(2)
    fire(g, 369)
    expect(g.scoped).toBe(0) // fov 90 for the shot
    tickGun(g, 514)
    expect(g.scoped).toBe(0)
    tickGun(g, 515) // exactly 146 frames later
    expect(g.scoped).toBe(2)
  })
  it('firing unscoped does not arm a re-zoom', () => {
    const g = newGun('awp')
    fire(g, 1000)
    tickGun(g, 1146)
    expect(g.scoped).toBe(0)
  })
  it('a reload is refused mid-bolt; after the bolt it starts and cancels the re-zoom (#90 r3)', () => {
    const g = newGun('awp')
    g.scoped = 1
    fire(g, 1000)
    g.ammo = 5
    expect(startReload(g, 1050)).toBe(false) // reload branch sits behind the attack cycle (source-read)
    expect(startReload(g, 1146)).toBe(true) // bolt cycle over
    tickGun(g, 1146)
    expect(g.scoped).toBe(0)
  })
})

describe('AWP spread (state-based, no accuracy growth)', () => {
  const g = newGun('awp')
  const sp = (o: { speed2d: number; onGround: boolean; ducked: boolean }) =>
    currentSpread(AWP, g, o)
  it('unscoped standing is 0.081 (measured)', () => {
    g.scoped = 0
    expect(sp({ speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(0.081, 6)
  })
  it('scoped table (source constants, sub-resolution on the rig)', () => {
    g.scoped = 1
    expect(sp({ speed2d: 0, onGround: true, ducked: false })).toBeCloseTo(0.001, 6)
    expect(sp({ speed2d: 0, onGround: true, ducked: true })).toBe(0)
    expect(sp({ speed2d: 10, onGround: true, ducked: false })).toBeCloseTo(0.001, 6)
    expect(sp({ speed2d: 11, onGround: true, ducked: false })).toBeCloseTo(0.1, 6)
    expect(sp({ speed2d: 140, onGround: true, ducked: false })).toBeCloseTo(0.1, 6)
    expect(sp({ speed2d: 141, onGround: true, ducked: false })).toBeCloseTo(0.25, 6)
    expect(sp({ speed2d: 0, onGround: false, ducked: false })).toBeCloseTo(0.85, 6)
  })
  it('unscoped adds 0.08 to every branch', () => {
    g.scoped = 0
    expect(sp({ speed2d: 200, onGround: true, ducked: false })).toBeCloseTo(0.33, 6)
    expect(sp({ speed2d: 0, onGround: true, ducked: true })).toBeCloseTo(0.08, 6)
    expect(sp({ speed2d: 0, onGround: false, ducked: false })).toBeCloseTo(0.93, 6)
  })
  it('does not grow with consecutive shots', () => {
    const h = newGun('awp')
    h.scoped = 1
    const before = currentSpread(AWP, h, { speed2d: 0, onGround: true, ducked: false })
    for (let n = 0; n < 5; n++) {
      h.scoped = 1
      fire(h, 1000 + n * 146)
    }
    h.scoped = 1
    expect(currentSpread(AWP, h, { speed2d: 0, onGround: true, ducked: false })).toBe(before)
  })
})

describe('AWP punch', () => {
  it('flat 2.0 up per shot, no lateral, no cap', () => {
    const g = newGun('awp')
    for (let n = 1; n <= 4; n++) {
      g.nextFireTick = 0
      fire(g, 1000)
      expect(g.punchPitch).toBeCloseTo(2.0 * n, 6)
      expect(g.punchYaw).toBe(0)
    }
  })
  it('decays under the global rule: len -= (10 + len*0.5) per second, per frame', () => {
    const g = newGun('awp')
    fire(g, 1000)
    tickGun(g, 1001)
    expect(g.punchPitch).toBeCloseTo(2 - (10 + 2 * 0.5) * 0.01, 6)
  })
})

describe('AWP maxspeed (sim)', () => {
  const run = (scoped: number) => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'CT')
    g.step()
    p.guns[1] = newGun('awp')
    p.slot = 1
    // open floor in the Blue spawn area, facing east
    p.move.pos = [-2500, -988, -64]
    p.move.yaw = 0
    ;(p.guns[1] as ReturnType<typeof newGun>).scoped = scoped
    p.input = { ...p.input, cmd: { ...p.input.cmd, forward: 1, yaw: 0 } }
    for (let t = 0; t < 120; t++) g.step()
    return Math.hypot(p.move.vel[0], p.move.vel[1])
  }
  it('runs at 210 unscoped and 150 zoomed', () => {
    expect(run(0)).toBeCloseTo(210, 0)
    expect(run(1)).toBeCloseTo(150, 0)
  })
})
