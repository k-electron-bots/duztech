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
