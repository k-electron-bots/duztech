import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Second-read of rows 1.84/1.120 (CWeaponBox::Touch, weapons.cpp:2012-2036): the touch has no freeze gate, only
// FL_ONGROUND on the box, a living player, and not VIP/shield. A frozen player standing on a resting box takes it.
const setup = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.startRound() // freeze
  g.step()
  return { g, a, b }
}

describe('weapon box touch during freeze', () => {
  it('a frozen player on a resting box that a teammate dropped in freeze picks it up', () => {
    const { g, a, b } = setup()
    a.guns[1] = newGun('ak47')
    a.slot = 1
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1000, 300, -64]
    a.input = { ...a.input, drop: true }
    g.step()
    a.input = { ...a.input, drop: false }
    for (let i = 0; i < 100 && !g.boxes.every((x) => x.resting); i++) g.step()
    const box = g.boxes.find((x) => x.weapon === 'ak47')
    if (!box) throw new Error('no box dropped')
    expect(box.resting).toBe(true)
    expect(g.phase).toBe('freeze')
    b.move.pos = [box.pos[0], box.pos[1], box.pos[2]]
    g.step()
    expect(g.phase).toBe('freeze')
    expect(b.guns[1]?.weaponId).toBe('ak47')
  })

  it('a player who already holds the slot leaves the box in place and takes no ammo from it (Touch :2049-2058, bRemove stays false)', () => {
    const { g, a, b } = setup()
    a.guns[1] = newGun('ak47')
    a.slot = 1
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1000, 300, -64]
    a.input = { ...a.input, drop: true }
    g.step()
    a.input = { ...a.input, drop: false }
    for (let i = 0; i < 100 && !g.boxes.every((x) => x.resting); i++) g.step()
    const box = g.boxes.find((x) => x.weapon === 'ak47')
    if (!box) throw new Error('no box dropped')
    b.guns[1] = newGun('m4a1')
    const pool = { ...b.ammoPool }
    b.move.pos = [box.pos[0], box.pos[1], box.pos[2]]
    for (let i = 0; i < 5; i++) g.step()
    expect(g.boxes).toContain(box)
    expect(b.guns[1]?.weaponId).toBe('m4a1')
    expect(b.ammoPool).toEqual(pool)
  })
})
