import { readFileSync } from 'node:fs'
import { ROUND_END_DWELL_SECONDS } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { FEED_LIFE_MS, killFeedEntry } from '../src/killfeed'
import { ROUND_BANNER, bannerState, roundRestarted, type BannerState } from '../src/round-banner'
import type { ServerMsg } from '@duztech/protocol'

type Snap = Extract<ServerMsg, { t: 'snap' }>

// Row E12 (docs/fidelity-coverage.md List 4), replica side, presentation timing of the
// death/round-end feedback flow. What this file pins, and what it does not:
//
//  - The sim-side constants are already VERIFIED/[R] and pinned elsewhere: the round-end
//    dwell is VERIFIED 5.0 s (row 1.102, #428, sim/test/round-flow.test.ts pins the exact
//    tick count) and the death-cam window is mp_dying_time 3.0 s [R] (test/dead-view.test.ts
//    pins the 3000 ms wall-clock boundary and the chase handover). They are NOT re-pinned
//    here; the dwell pin below builds its timeline FROM ROUND_END_DWELL_SECONDS.
//  - This file pins the PRESENTATION half: which text the center-screen element shows,
//    when the banner appears and clears relative to the snapshots that carry/clear
//    roundWinner, and the freeze-countdown semantics, driven over the real round-banner.ts
//    module that main.ts calls once per rendered frame.
//  - Frame quantization: main.ts only stores a snapshot in onmessage and calls bannerState
//    inside the per-frame render loop, so the banner becomes visible on the first frame
//    after the winning snap arrives and clears on the first frame after the restart snap
//    arrives (same mechanism argument as view-lock-timing.test.ts). Where bannerState is
//    CALLED is not pinnable from this test; the timeline pins below would stay green if a
//    future change moved the call into onmessage (arrival-time delivery is tighter).
// Classification: replica-side measured (not reference-verified). The reference client's
// own banner timing stays UNVERIFIED; row E12 stays UNCHECKED.

const BASE: Snap = {
  t: 'snap',
  tick: 0,
  ack: 0,
  players: [],
  pickups: [],
  boxes: [],
  score: { T: 0, CT: 0 },
  events: [],
  roundWinner: null,
  freezeUntil: 0,
  waiting: false,
}

describe('round banner copy [R]', () => {
  it('pins the reference message set', () => {
    expect(ROUND_BANNER).toEqual({
      T: 'Terrorists Win!',
      CT: 'Counter-Terrorists Win!',
      draw: 'Round Draw!',
    })
  })

  it.each([
    ['T', 'Terrorists Win!'],
    ['CT', 'Counter-Terrorists Win!'],
    ['draw', 'Round Draw!'],
  ] as const)('shows %s as %s', (winner, text) => {
    const s = bannerState({ ...BASE, roundWinner: winner }, 0, 0, true)
    expect(s).toEqual({ visible: true, text })
  })
})

describe('freeze countdown', () => {
  // freezeUntil 300 ticks with the snap at tick 0 arriving at wall 0: 3.0 s left at
  // arrival, decaying with the wall clock, ceiling to whole seconds, hidden at/past 0.
  const frozen: Snap = { ...BASE, freezeUntil: 300 }
  it('counts down whole seconds and hides at zero', () => {
    expect(bannerState(frozen, 0, 0, true).text).toBe('Round starts in 3')
    expect(bannerState(frozen, 0, 1, true).text).toBe('Round starts in 3')
    expect(bannerState(frozen, 0, 999, true).text).toBe('Round starts in 3')
    expect(bannerState(frozen, 0, 1000, true).text).toBe('Round starts in 2')
    expect(bannerState(frozen, 0, 2999, true).text).toBe('Round starts in 1')
    expect(bannerState(frozen, 0, 3000, true)).toEqual({ visible: false, text: '' })
    expect(bannerState(frozen, 0, 3100, true).visible).toBe(false)
  })
  it('hides when not playing, even mid-freeze or mid-dwell', () => {
    expect(bannerState(frozen, 0, 0, false).visible).toBe(false)
    expect(bannerState({ ...BASE, roundWinner: 'T' }, 0, 0, false).visible).toBe(false)
  })
})

describe('dwell presentation window', () => {
  // A round ends at wall T_END: the winning snap arrives then, the restart snap (winner
  // cleared) exactly ROUND_END_DWELL_SECONDS later. Drive frames at a fixed cadence; the
  // banner must be visible from the first frame at/after T_END to the last frame before
  // the first frame at/after T_END + dwell, so the on-screen window matches the VERIFIED
  // dwell within one frame at each end.
  it.each([30, 60, 144])('tracks the %d fps frame cadence within one frame', (fps) => {
    const frameMs = 1000 / fps
    const dwellMs = ROUND_END_DWELL_SECONDS * 1000
    const tEnd = 100.7 // mid-frame, not aligned to the cadence
    const snaps: { at: number; snap: Snap }[] = [
      { at: 0, snap: { ...BASE } },
      { at: tEnd, snap: { ...BASE, roundWinner: 'CT' } },
      { at: tEnd + dwellMs, snap: { ...BASE } },
    ]
    let cur = snaps[0]
    let next = 1
    let first: number | null = null
    let last: number | null = null
    let cleared = false
    for (let f = 0; f * frameMs < tEnd + dwellMs + 3 * frameMs; f++) {
      const t = f * frameMs
      while (next < snaps.length && snaps[next].at <= t) cur = snaps[next++]
      const s: BannerState = bannerState(cur.snap, cur.at, t, true)
      if (s.text === 'Counter-Terrorists Win!') {
        expect(cleared).toBe(false) // no flicker back on after the clear
        if (first === null) first = t
        last = t
      } else if (first !== null) {
        cleared = true
      }
    }
    expect(first).not.toBeNull()
    expect(last).not.toBeNull()
    const windowMs = (last as number) - (first as number)
    // One frame of quantization at each end: windowMs in (dwell - 2 frames, dwell).
    expect(windowMs).toBeGreaterThan(dwellMs - 2 * frameMs - 0.001)
    expect(windowMs).toBeLessThan(dwellMs)
    // First banner frame is the first frame at/after the winning snap.
    expect((first as number) - tEnd).toBeGreaterThanOrEqual(0)
    expect((first as number) - tEnd).toBeLessThan(frameMs)
  })

  it('shows nothing during live play (no winner, no freeze)', () => {
    expect(bannerState(BASE, 0, 0, true)).toEqual({ visible: false, text: '' })
  })
})

describe('restart transition', () => {
  it('roundRestarted fires only on the winner-set -> cleared transition', () => {
    const live = { ...BASE }
    const won = { ...BASE, roundWinner: 'T' as const }
    expect(roundRestarted(null, live)).toBe(false) // first snap ever
    expect(roundRestarted(live, live)).toBe(false) // mid-round
    expect(roundRestarted(live, won)).toBe(false) // round END, not restart
    expect(roundRestarted(won, won)).toBe(false) // mid-dwell
    expect(roundRestarted(won, { ...BASE, roundWinner: 'CT' })).toBe(false) // no direct swap
    expect(roundRestarted(won, live)).toBe(true) // the restart snap
  })

  it('the kill feed survives the restart: expiry is time-based only', () => {
    // A kill in the last second of a round stays on screen through the dwell and into the
    // next freeze (FEED_LIFE_MS 6000 vs the VERIFIED 5.0 s dwell); nothing clears the feed
    // at the restart. The module pin: an entry's die is fixed at creation.
    const e = killFeedEntry(
      { killer: 1, victim: 2, weapon: 'm4a1', headshot: false },
      1,
      () => 'n',
      (id) => (id === 1 ? 'T' : 'CT'),
      4900,
    )
    expect(e.die).toBe(4900 + FEED_LIFE_MS)
    // The outlives-the-dwell claim, pinned (reviewer catch: a FEED_LIFE_MS 6000 -> 4000
    // mutation survived the comment-only version of this test).
    expect(FEED_LIFE_MS).toBeGreaterThan(ROUND_END_DWELL_SECONDS * 1000)
    // The call-site pin: main.ts must not reset the feed (no clear anywhere, including the
    // restart transition that does clear decals). The die-gated shift in the render loop is
    // the one allowed removal; any other removal shape (reset, splice, pop, fill, or a shift
    // without the die guard) is a clear.
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    expect(src).not.toMatch(/feed\.length\s*=\s*0/)
    expect(src).not.toMatch(/feed\.splice\(/)
    expect(src).not.toMatch(/feed\.pop\(/)
    expect(src).not.toMatch(/feed\.fill\(/)
    const shiftLines = src.split('\n').filter((l) => l.includes('feed.shift('))
    expect(shiftLines.length).toBeGreaterThan(0)
    for (const l of shiftLines) expect(l).toMatch(/\.die\s*</)
    // The restart transition wipes decals (loose: call site + a nearby clear, robust to
    // reformatting).
    const m = src.match(/roundRestarted\(lastSnap, m\)/)
    expect(m).not.toBeNull()
    if (m?.index === undefined) throw new Error('Missing round restart match index')
    expect(src.slice(m.index, m.index + 120)).toMatch(/impactDecals\.clear\(\)/)
  })
})
