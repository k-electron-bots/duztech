import { describe, expect, it } from 'vitest'
import {
  confirmSelect,
  expireSelect,
  SELECT_TIMEOUT_MS,
  slotKey,
  wheelPrev,
} from '../src/weaponselect'

// Playtest bug 12-05: wheel-up from the AWP highlights the knife, and the next click (meant to shoot)
// confirmed it and was swallowed. The open list now closes by itself, so a late click fires.
describe('weapon select idle timeout', () => {
  it('wheel-up from the AWP highlights the knife and an immediate click confirms it (stock)', () => {
    const s = wheelPrev(null, 1, [1, 2, 3])
    expect(s).toBe(3)
    expect(confirmSelect(s)).toEqual({ state: null, send: 3, swallowed: true })
  })
  it('an idle highlight closes after the timeout, so the next click is a plain shot', () => {
    const s = wheelPrev(null, 1, [1, 2, 3])
    const later = expireSelect(s, 1000, 1000 + SELECT_TIMEOUT_MS)
    expect(later).toBeNull()
    expect(confirmSelect(later)).toEqual({ state: null, swallowed: false })
  })
  it('stays open just before the timeout and for the menu state', () => {
    expect(expireSelect(3, 1000, 1000 + SELECT_TIMEOUT_MS - 1)).toBe(3)
    expect(expireSelect('menu', 0, SELECT_TIMEOUT_MS + 5)).toBeNull()
    expect(expireSelect(null, 0, 99999)).toBeNull()
  })
  it('fast switch: a slot key switches at once AND drops an older wheel highlight (review #353)', () => {
    const hl = wheelPrev(null, 1, [1, 2, 3]) // knife highlighted
    const r = slotKey(hl, 1, [1, 2, 3], true)
    expect(r.send).toBe(1)
    expect(r.state).toBeNull() // else the next click confirms the knife and is swallowed
    expect(confirmSelect(r.state)).toEqual({ state: null, swallowed: false })
  })
})
