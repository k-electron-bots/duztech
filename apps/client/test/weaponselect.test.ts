import { describe, expect, it } from 'vitest'
import {
  type Slot,
  type SelectState,
  closeSelect,
  confirmSelect,
  slotKey,
  wheelNext,
  wheelPrev,
} from '../src/weaponselect'

// Weapon selection HUD, ported from cs16-client cl_dll/ammo.cpp (SelectSlot 437-500, UserCmd_NextWeapon 904,
// UserCmd_PrevWeapon 945, Think 361-405). One weapon per bucket: slot 1 primary, 2 pistol, 3 knife.
const none: SelectState = null
const all: Slot[] = [1, 2, 3]

describe('slot keys', () => {
  it('fast switch: a key with one weapon in the bucket switches at once', () => {
    const r = slotKey(none, 1, all, true)
    expect(r.send).toBe(1)
    expect(r.state).toBe(none)
  })
  it('fast switch: an empty bucket does nothing', () => {
    const r = slotKey(none, 1, [2, 3], true)
    expect(r.send).toBeUndefined()
    expect(r.state).toBe(none)
  })
  it('menu mode: a key highlights the weapon, the attack press confirms it', () => {
    const r = slotKey(none, 2, all, false)
    expect(r.send).toBeUndefined()
    expect(r.state).toBe(2)
    const c = confirmSelect(r.state)
    expect(c.send).toBe(2)
    expect(c.state).toBe(none)
    expect(c.swallowed).toBe(true)
  })
  it('menu mode: an empty bucket opens the list with nothing highlighted', () => {
    const r = slotKey(none, 1, [2, 3], false)
    expect(r.state).toBe('menu')
    const c = confirmSelect(r.state)
    expect(c.send).toBeUndefined()
    expect(c.swallowed).toBe(true)
  })
  it('keys other than 1-3 are ignored', () => {
    expect(slotKey(none, 4, all, true).send).toBeUndefined()
  })
})

describe('mouse wheel', () => {
  it('next moves the highlight down the list from the current weapon, wrapping', () => {
    expect(wheelNext(none, 2, all)).toBe(3)
    expect(wheelNext(3, 2, all)).toBe(1) // wraps from the knife to the primary
    expect(wheelNext(1, 2, all)).toBe(2)
  })
  it('prev moves up, wrapping', () => {
    expect(wheelPrev(none, 2, all)).toBe(1)
    expect(wheelPrev(1, 2, all)).toBe(3)
  })
  it('skips empty slots', () => {
    expect(wheelNext(none, 2, [2, 3])).toBe(3)
    expect(wheelNext(3, 3, [2, 3])).toBe(2)
    expect(wheelPrev(none, 3, [2, 3])).toBe(2)
  })
  it('starts from the held weapon when the menu was only opened', () => {
    expect(wheelNext('menu', 2, all)).toBe(3)
  })
  it('a lone weapon wraps to itself', () => {
    expect(wheelNext(none, 3, [3])).toBe(3)
  })
  it('the wheel alone sends nothing; only confirm does', () => {
    const s = wheelNext(none, 2, all)
    expect(confirmSelect(s).send).toBe(3)
  })
})

describe('close (escape)', () => {
  it('drops the highlight', () => {
    expect(closeSelect(2)).toBe(none)
  })
  it('confirm with no highlight swallows nothing', () => {
    expect(confirmSelect(none)).toEqual({ state: none, swallowed: false })
  })
})
