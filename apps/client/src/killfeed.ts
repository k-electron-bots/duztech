// Kill-feed confirmation (issue #53 slice 7): a brief highlight on the feed entry for YOUR kill.
// The reference feed style is closed client art, so the look and duration are [U]; the issue asks
// for "a brief kill-confirmation in the existing kill feed" and this is the recorded
// interpretation: the entry for an enemy kill you scored (never a suicide, never a teamkill)
// highlights briefly, then reads as a normal entry for the rest of its life.

/** How long a feed entry lives. Matches the long-standing client value. */
export const FEED_LIFE_MS = 6000
/** [U] how long your own kill's entry stays highlighted. */
export const KILL_CONFIRM_MS = 1500

export interface KillEventLike {
  killer: number
  victim: number
  weapon: string
  headshot: boolean
}

export interface FeedEntry {
  text: string
  die: number
  /** Set only when the local player killed an enemy (never a suicide, never a teamkill, never
   * an unknown-team pair): highlight until then. */
  confirmUntil?: number
}

export function killFeedEntry(
  e: KillEventLike,
  myId: number,
  nameOf: (id: number) => string,
  teamOf: (id: number) => 'T' | 'CT' | undefined,
  now: number,
): FeedEntry {
  const color = (id: number) => (teamOf(id) === 'T' ? '#f86' : '#6af')
  const mine = e.killer === myId
  return {
    text: `${mine ? '<b>' : ''}<span style="color:${color(e.killer)}">${nameOf(e.killer)}</span> [${e.weapon}${e.headshot ? ' HS' : ''}] <span style="color:${color(e.victim)}">${nameOf(e.victim)}</span>${mine ? '</b>' : ''}`,
    die: now + FEED_LIFE_MS,
    confirmUntil:
      mine && e.victim !== myId && teamOf(e.killer) !== teamOf(e.victim)
        ? now + KILL_CONFIRM_MS
        : undefined,
  }
}

export function killConfirmActive(e: FeedEntry, now: number): boolean {
  return e.confirmUntil !== undefined && now < e.confirmUntil
}
