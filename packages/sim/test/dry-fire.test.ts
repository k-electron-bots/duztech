import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { type FireInput, autoReload, newGun, tickGun, tryFire } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Issue #42, row 1.27. Empty trigger pull: click, no shot, no reload, 0.2 s next-attack lock (source-read [R]).
// Auto-reload starts only on a tick with no trigger held and the lock expired (rig: ~11 ticks after release).
const fi = (tick: number, o: Partial<FireInput> = {}): FireInput => ({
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

describe('dry fire (#42)', () => {
  it('an empty pull clicks, fires nothing, does not reload, and locks 0.2 s', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    expect(tryFire(g, fi(100))).toBeNull()
    expect(g.reloadDoneTick).toBe(0)
    expect(g.dryClickTick).toBe(100)
    expect(g.nextFireTick).toBe(120)
  })

  it('held auto trigger on empty: a click every 20 ticks, never a reload, over 300 ticks', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    const clicks: number[] = []
    for (let t = 100; t < 400; t++) {
      tickGun(g, t)
      tryFire(g, fi(t, { triggerEdge: t === 100 }))
      if (g.dryClickTick === t) clicks.push(t)
      autoReload(g, t, true)
    }
    expect(g.reloadDoneTick).toBe(0)
    expect(clicks[0]).toBe(100)
    expect(clicks[1]).toBe(120)
    expect(clicks).toHaveLength(15)
  })

  it('no click inside the lock', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100))
    g.dryClickTick = -1
    tryFire(g, fi(119))
    expect(g.dryClickTick).toBe(-1)
  })

  it('semi guns click once per press, not while held', () => {
    const g = newGun('usp')
    g.ammo = 0
    tryFire(g, fi(100, { triggerEdge: true }))
    expect(g.dryClickTick).toBe(100)
    g.dryClickTick = -1
    tryFire(g, fi(130, { triggerEdge: false })) // held, no new press
    expect(g.dryClickTick).toBe(-1)
    tryFire(g, fi(131, { triggerEdge: true })) // new press
    expect(g.dryClickTick).toBe(131)
  })

  it('auto-reload starts after release once the lock has expired, not before', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100)) // lock until 120
    autoReload(g, 105, false) // released but still locked
    expect(g.reloadDoneTick).toBe(0)
    autoReload(g, 110, true) // lock over? no, and held
    expect(g.reloadDoneTick).toBe(0)
    autoReload(g, 120, true) // lock over but trigger held
    expect(g.reloadDoneTick).toBe(0)
    autoReload(g, 120, false)
    expect(g.reloadDoneTick).toBe(120 + Math.round(3.05 * 100))
  })

  it('auto-reload does nothing with a non-empty magazine or no reserve', () => {
    const g = newGun('m4a1')
    autoReload(g, 500, false)
    expect(g.reloadDoneTick).toBe(0)
    const h = newGun('m4a1')
    h.ammo = 0
    h.reserve = 0
    autoReload(h, 500, false)
    expect(h.reloadDoneTick).toBe(0)
  })

  it('in a game: last round then held trigger never reloads; release starts it; click event is emitted', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'T')
    for (let i = 0; i < 80; i++) g.step()
    const gun = p.guns[p.slot]
    if (!gun) throw new Error('no gun')
    gun.ammo = 0
    let clicks = 0
    p.input = { ...p.input, fire: true, firePresses: 1 }
    for (let i = 0; i < 100; i++) {
      for (const e of g.step()) if (e.t === 'dry') clicks++
      p.input = { ...p.input, fire: true, firePresses: 0 }
    }
    expect(gun.reloadDoneTick).toBe(0)
    expect(clicks).toBeGreaterThan(0)
    p.input = { ...p.input, fire: false }
    for (let i = 0; i < 30; i++) g.step()
    expect(gun.reloadDoneTick).toBeGreaterThan(0)
  })
})
