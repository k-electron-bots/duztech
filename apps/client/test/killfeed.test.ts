import { describe, expect, it } from 'vitest'
import { FEED_LIFE_MS, KILL_CONFIRM_MS, killConfirmActive, killFeedEntry } from '../src/killfeed'

// Issue #53 slice 7: a brief kill-confirmation in the existing kill feed. Your own kill's entry
// highlights for KILL_CONFIRM_MS; other entries never do. Look and duration are [U] (closed
// client art; the issue asks only for "a brief kill-confirmation in the existing kill feed").
const nameOf = (id: number) => (id === 1 ? 'me' : id === 2 ? 'them' : 'other')
const teamOf = (id: number) => (id === 1 || id === 3 ? ('T' as const) : ('CT' as const))

describe('kill-feed confirmation (#53 slice 7)', () => {
  it('your kill confirms for KILL_CONFIRM_MS, then reads as a normal entry', () => {
    const e = killFeedEntry(
      { killer: 1, victim: 2, weapon: 'm4a1', headshot: false },
      1,
      nameOf,
      teamOf,
      1000,
    )
    expect(e.confirmUntil).toBe(1000 + KILL_CONFIRM_MS)
    expect(killConfirmActive(e, 1000)).toBe(true)
    expect(killConfirmActive(e, 1000 + KILL_CONFIRM_MS - 1)).toBe(true)
    expect(killConfirmActive(e, 1000 + KILL_CONFIRM_MS)).toBe(false)
    expect(e.die).toBe(1000 + FEED_LIFE_MS) // the entry itself lives on
  })

  it("someone else's kill never confirms, even while fresh", () => {
    const e = killFeedEntry(
      { killer: 2, victim: 1, weapon: 'ak47', headshot: true },
      1,
      nameOf,
      teamOf,
      1000,
    )
    expect(e.confirmUntil).toBeUndefined()
    expect(killConfirmActive(e, 1000)).toBe(false)
  })

  it('your own teamkill never confirms (a teamkill is not a kill to celebrate)', () => {
    const e = killFeedEntry(
      { killer: 1, victim: 3, weapon: 'm4a1', headshot: false }, // both T
      1,
      nameOf,
      teamOf,
      1000,
    )
    expect(e.confirmUntil).toBeUndefined()
    expect(killConfirmActive(e, 1000)).toBe(false)
  })

  it('your own suicide (fall/drown/world) never confirms', () => {
    const e = killFeedEntry(
      { killer: 1, victim: 1, weapon: 'drown', headshot: false },
      1,
      nameOf,
      teamOf,
      1000,
    )
    expect(e.confirmUntil).toBeUndefined()
    expect(killConfirmActive(e, 1000)).toBe(false)
  })

  it('the entry text is unchanged: bold on your kills, team colors, weapon and HS suffix', () => {
    const mine = killFeedEntry(
      { killer: 1, victim: 2, weapon: 'awp', headshot: true },
      1,
      nameOf,
      teamOf,
      0,
    )
    expect(mine.text).toBe(
      '<b><span style="color:#f86">me</span> [awp HS] <span style="color:#6af">them</span></b>',
    )
    const theirs = killFeedEntry(
      { killer: 2, victim: 3, weapon: 'glock18', headshot: false },
      1,
      nameOf,
      teamOf,
      0,
    )
    expect(theirs.text).toBe(
      '<span style="color:#6af">them</span> [glock18] <span style="color:#f86">other</span>',
    )
  })
})
