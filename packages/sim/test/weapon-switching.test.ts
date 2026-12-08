import { describe, expect, it } from 'vitest'
import { Game, emptyInput } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { WEAPON_WEIGHT, nextBestSlot, shouldAutoSwitch } from '../src/weaponswitch'

// Weapon switching parity [R] (the reference source tree: weapontype.h weights, CBasePlayer::SelectItem / SelectLastItem /
// SwitchWeapon / AddPlayerItem, CHalfLifeMultiplay::FShouldSwitchWeapon / GetNextBestWeapon).
const setup = () => {
  const g = new Game(loadArena(), 3)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1000, 300, -64]
  return { g, a, b }
}
const press = (
  p: { input: ReturnType<typeof emptyInput> },
  patch: Partial<ReturnType<typeof emptyInput>>,
) => {
  p.input = { ...emptyInput(), ...patch }
}

describe('weapon weights (weapontype.h)', () => {
  it('constants for the in-game weapons', () => {
    expect(WEAPON_WEIGHT.knife).toBe(0)
    expect(WEAPON_WEIGHT.usp).toBe(5)
    expect(WEAPON_WEIGHT.glock18).toBe(5)
    expect(WEAPON_WEIGHT.m4a1).toBe(25)
    expect(WEAPON_WEIGHT.awp).toBe(30)
  })
})

describe('FShouldSwitchWeapon', () => {
  it('switches only to a strictly heavier weapon', () => {
    expect(shouldAutoSwitch(1, 'm4a1', 'usp')).toBe(true)
    expect(shouldAutoSwitch(1, 'm4a1', 'knife')).toBe(true)
    expect(shouldAutoSwitch(1, 'awp', 'm4a1')).toBe(true)
    expect(shouldAutoSwitch(1, 'm4a1', 'awp')).toBe(false)
    expect(shouldAutoSwitch(1, 'usp', 'glock18')).toBe(false) // equal weight
    expect(shouldAutoSwitch(1, 'knife', 'usp')).toBe(false)
  })
  it('autoswitch 0 never switches', () => {
    expect(shouldAutoSwitch(0, 'awp', 'knife')).toBe(false)
  })
  it('no active weapon: always switch', () => {
    expect(shouldAutoSwitch(0, 'usp', null)).toBe(true)
  })
})

describe('GetNextBestWeapon', () => {
  const guns = (...ids: [1 | 2 | 3, string][]) =>
    Object.fromEntries(ids.map(([s, id]) => [s, newGun(id)]))
  it('highest weight other than the current weapon', () => {
    expect(nextBestSlot(guns([1, 'awp'], [2, 'usp'], [3, 'knife']), 1)).toBe(2)
    expect(nextBestSlot(guns([1, 'awp'], [2, 'usp'], [3, 'knife']), 2)).toBe(1)
    expect(nextBestSlot(guns([2, 'usp'], [3, 'knife']), 2)).toBe(3)
    expect(nextBestSlot(guns([3, 'knife']), 3)).toBe(null)
  })
})

describe('drop picks the next best weapon (Game level)', () => {
  it('dropping the AWP while holding pistol and knife lands on the pistol', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('awp')
    press(a, { slot: 1 })
    g.step()
    expect(a.slot).toBe(1)
    press(a, { drop: true })
    g.step()
    expect(a.slot).toBe(2)
    expect(a.guns[1]).toBeUndefined()
  })
  it('dropping the pistol while holding a primary lands on the primary', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    press(a, { slot: 2 })
    g.step()
    press(a, { drop: true })
    g.step()
    expect(a.slot).toBe(1)
    expect(a.guns[2]).toBeUndefined()
  })
})

describe('lastinv (SelectLastItem)', () => {
  it('toggles between the last two weapons', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    press(a, { slot: 1 })
    g.step()
    expect(a.slot).toBe(1)
    press(a, { lastinv: true })
    g.step()
    expect(a.slot).toBe(2) // back to the pistol it came from
    press(a, { lastinv: true })
    g.step()
    expect(a.slot).toBe(1)
  })

  it('with no last weapon (fresh spawn) goes to the first other held slot in slot order', () => {
    const { g, a } = setup()
    expect(a.slot).toBe(2)
    press(a, { lastinv: true })
    g.step()
    expect(a.slot).toBe(3) // primary absent, pistol is active, next is the knife
    a.guns[1] = newGun('awp')
    press(a, { slot: 2 })
    g.step()
    press(a, { slot: 3 })
    g.step()
    press(a, { lastinv: true })
    g.step()
    expect(a.slot).toBe(2)
  })

  it('a new round clears the last weapon', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    press(a, { slot: 1 })
    g.step()
    g.startRound()
    expect(a.lastSlot).toBe(0)
  })

  it('dropping a weapon forgets it as the last weapon', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    press(a, { slot: 1 })
    g.step()
    press(a, { drop: true })
    g.step()
    expect(a.guns[1]).toBeUndefined()
    expect(a.lastSlot).not.toBe(1)
  })

  it('lastinv applies on the tick it is sent (the sim acts on every tick it sees; the room sends it once)', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    press(a, { slot: 1 })
    g.step()
    press(a, { lastinv: true })
    g.step()
    expect(a.slot).toBe(2)
  })
})

describe('autoswitch on pickup (armoury and dropped boxes)', () => {
  const dropFor = (g: Game, owner: { move: { pos: [number, number, number] } }) => {
    g.boxes.push({
      id: 900,
      weapon: 'm4a1',
      ammo: 30,
      reserve: 90,
      silenced: false,
      pos: [...owner.move.pos] as [number, number, number],
      vel: [0, 0, 0],
      resting: true,
      bornTick: g.tick,
    })
  }
  it('picking up a primary with autoswitch on deploys it and remembers the pistol as last', () => {
    const { g, b } = setup()
    expect(b.slot).toBe(2)
    dropFor(g, b)
    press(b, { autoSwitch: 1 })
    g.step()
    expect(b.guns[1]?.weaponId).toBe('m4a1')
    expect(b.slot).toBe(1)
    expect(b.lastSlot).toBe(2)
  })
  it('with autoswitch off the weapon is picked up but the held weapon stays', () => {
    const { g, b } = setup()
    dropFor(g, b)
    press(b, { autoSwitch: 0 })
    g.step()
    expect(b.guns[1]?.weaponId).toBe('m4a1')
    expect(b.slot).toBe(2)
  })
  it('armoury pickup with autoswitch on deploys the primary and remembers the pistol', () => {
    const { g, b } = setup()
    const pk = g.map.pickups.find((p) => p.weapon === 'm4a1' || p.weapon === 'awp')
    if (!pk) throw new Error('arena has no m4a1/awp armoury pickup')
    b.move.pos = [pk.pos[0], pk.pos[1], pk.pos[2]]
    press(b, { autoSwitch: 1 })
    g.step()
    expect(b.guns[1]?.weaponId).toBe(pk.weapon)
    expect(b.slot).toBe(1)
    expect(b.lastSlot).toBe(2)
  })
  it('armoury pickup with autoswitch off keeps the held weapon', () => {
    const { g, b } = setup()
    const pk = g.map.pickups.find((p) => p.weapon === 'm4a1' || p.weapon === 'awp')
    if (!pk) throw new Error('arena has no m4a1/awp armoury pickup')
    b.move.pos = [pk.pos[0], pk.pos[1], pk.pos[2]]
    press(b, { autoSwitch: 0 })
    g.step()
    expect(b.guns[1]?.weaponId).toBe(pk.weapon)
    expect(b.slot).toBe(2)
  })
})

describe('no autoswitch when empty (the stock check is compiled out)', () => {
  it('an empty gun stays selected after dry fire', () => {
    const { g, a } = setup()
    const m = newGun('m4a1')
    m.ammo = 0
    m.reserve = 0
    a.guns[1] = m
    press(a, { slot: 1 })
    g.step()
    for (let i = 0; i < 400; i++) {
      press(a, { fire: true, firePresses: i % 2 })
      g.step()
    }
    expect(a.slot).toBe(1)
  })
})
