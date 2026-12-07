import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newGun } from '../src/gun'

// Freeze branch [R]: aim and weapon switching work; movement, firing, reloading and zoom do not. Scope never carries across a round restart.
const frozenGame = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  g.addPlayer(2, 'b', 'CT')
  g.startRound()
  return { g, a }
}

describe('freeze gates (#42 review)', () => {
  it('a reload requested during the freeze is not accepted', () => {
    const { g, a } = frozenGame()
    const gun = a.guns[a.slot]
    if (!gun) throw new Error('no gun')
    gun.ammo = 10
    a.input = { ...a.input, reload: true }
    for (let i = 0; i < 20; i++) g.step()
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    expect(gun.reloadDoneTick).toBe(0)
  })
  it('a scope toggle during the freeze is not accepted', () => {
    const { g, a } = frozenGame()
    const gun = newGun('awp')
    a.guns[1] = gun
    a.slot = 1
    a.input = { ...a.input, scope: true }
    for (let i = 0; i < 20; i++) g.step()
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    expect(gun.scoped).toBe(0)
  })
  it('a scoped state does not carry across a round restart, held or holstered', () => {
    const { g, a } = frozenGame()
    const held = a.guns[a.slot]
    const awp = newGun('awp')
    a.guns[1] = awp
    if (!held) throw new Error('no gun')
    held.scoped = 1
    awp.scoped = 2
    a.alive = true
    g.startRound()
    expect(a.guns[a.slot]?.scoped).toBe(0)
    expect(a.guns[1]?.scoped).toBe(0)
  })
})

// FIXES/ADD re-read (verification batch, tier A item 1): pm_shared.cpp:2124/2695 only prevent
// duck/jump during freeze when the mp_freezetime_duck/jump cvars are 0; the stock defaults are 1,
// so duck and jump work during freeze and only walking/fire are blocked (maxspeed 0).
describe('freeze duck/jump (stock cvar defaults allow both during freeze)', () => {
  it('a duck press during the freeze ducks the player', () => {
    const { g, a } = frozenGame()
    a.input = { ...a.input, cmd: { ...a.input.cmd, duck: true } }
    for (let i = 0; i < 50; i++) g.step()
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    expect(a.move.ducked).toBe(true)
  })
  it('a jump during the freeze gives upward velocity', () => {
    const { g, a } = frozenGame()
    for (let i = 0; i < 30; i++) g.step() // the respawn is 25u above the floor (player.cpp:6231): land first (24 ticks), a jump needs ground
    expect(a.move.onGround).toBe(true)
    a.input = { ...a.input, cmd: { ...a.input.cmd, jump: true } }
    let maxVz = 0
    for (let i = 0; i < 15; i++) {
      g.step()
      maxVz = Math.max(maxVz, a.move.vel[2])
    }
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    expect(maxVz).toBeGreaterThan(0)
  })
  it('walking during the freeze still gives no horizontal speed', () => {
    const { g, a } = frozenGame()
    a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 400, jump: true } }
    for (let i = 0; i < 30; i++) g.step()
    expect(Math.hypot(a.move.vel[0], a.move.vel[1])).toBe(0)
  })
  it('firing during the freeze stays blocked while jumping', () => {
    const { g, a } = frozenGame()
    const gun = a.guns[a.slot]
    if (!gun) throw new Error('no gun')
    const ammo = gun.ammo
    a.input = { ...a.input, fire: true, cmd: { ...a.input.cmd, jump: true } }
    for (let i = 0; i < 20; i++) g.step()
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    expect(gun.ammo).toBe(ammo)
  })
})
