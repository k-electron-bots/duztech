import { describe, expect, it } from 'vitest'
import {
  lastCompassHitIndexes,
  PAIN_FADE_MS,
  PAIN_POOL,
  PainCompass,
  showsPainDirection,
} from '../src/damage-direction'

// Row 1.41: pain compass. angleDeg is CSS-clockwise: 0 = attacker dead ahead on screen,
// +90 = screen right, -90 = screen left, 180 = behind. viewYaw uses the sim convention
// (degrees, forward = [cos(yaw), sin(yaw)]).
describe('pain compass angles', () => {
  const c = () => new PainCompass()
  it('attacker dead ahead reads 0 under a rotated view', () => {
    const yaw = 37
    const m = c()
    m.addHit(
      1000,
      100 + Math.cos((yaw * Math.PI) / 180) * 50,
      200 + Math.sin((yaw * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(m.active(1000, yaw)[0].angleDeg).toBeCloseTo(0, 5)
  })
  it('attacker dead behind reads 180 under a rotated view', () => {
    const yaw = 37
    const m = c()
    m.addHit(
      1000,
      100 - Math.cos((yaw * Math.PI) / 180) * 50,
      200 - Math.sin((yaw * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(Math.abs(m.active(1000, yaw)[0].angleDeg)).toBeCloseTo(180, 5)
  })
  it('attacker on the screen left reads -90, screen right +90', () => {
    const yaw = 37
    const left = c()
    left.addHit(
      1000,
      100 + Math.cos(((yaw + 90) * Math.PI) / 180) * 50,
      200 + Math.sin(((yaw + 90) * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(left.active(1000, yaw)[0].angleDeg).toBeCloseTo(-90, 5)
    const right = c()
    right.addHit(
      1000,
      100 + Math.cos(((yaw - 90) * Math.PI) / 180) * 50,
      200 + Math.sin(((yaw - 90) * Math.PI) / 180) * 50,
      100,
      200,
    )
    expect(right.active(1000, yaw)[0].angleDeg).toBeCloseTo(90, 5)
  })
  it('the same world hit rotates with the view yaw', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200) // attacker due +x of the victim
    expect(m.active(1000, 0)[0].angleDeg).toBeCloseTo(0, 5) // facing +x: ahead
    expect(m.active(1000, 90)[0].angleDeg).toBeCloseTo(90, 5) // facing +y: attacker is screen right
  })
  it('fades linearly over the window and expires', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200)
    expect(m.active(1000, 0)[0].opacity).toBeCloseTo(1, 5)
    expect(m.active(1000 + PAIN_FADE_MS / 2, 0)[0].opacity).toBeCloseTo(0.5, 5)
    expect(m.active(1000 + PAIN_FADE_MS, 0)).toEqual([])
  })
  it('several hits within the window stack by direction', () => {
    const m = c()
    m.addHit(1000, 150, 200, 100, 200)
    m.addHit(1100, 100, 150, 100, 200)
    const a = m.active(1100, 0)
    expect(a).toHaveLength(2)
    expect(a[0].angleDeg).toBeCloseTo(0, 5)
    expect(a[1].angleDeg).toBeCloseTo(90, 5)
  })
  it('two hits in the same tick stack two arcs today: the disclosed divergence (source sends one message)', () => {
    // Reproduction on the current API (no tick): both arcs show. The source emits ONE Damage
    // message per frame carrying the LAST inflictor's Center (dmg_inflictor overwritten per
    // hit, basemonster.cpp:436-439; one message per frame, player.cpp:7785-7824), so the
    // reference compass would show a single arc at the second attacker's bearing.
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200) // attacker due +x: bearing 0
    m.addHit(1000, 100, 150, 100, 200) // attacker due +y: bearing 90
    expect(m.active(1000, 0)).toHaveLength(2)
  })
})

describe('snap preselection (row 1.41, source one message per frame)', () => {
  // Source message semantics: dmg_take accumulates per frame and dmg_inflictor keeps the LAST
  // inflictor (basemonster.cpp:436-441), so the single per-frame Damage message shows only the
  // last attacker's origin (player.cpp:7785-7824). The wire carries one hit event per hit with
  // an occurrence tick (et) stamped by the room; lastCompassHitIndexes preselects, BEFORE any
  // compass mutation, the last eligible hit per et plus every unstamped hit, and the ingestion
  // loop skips only the compass add for preselected-out hits. Not renderer-appearance proof.
  const feedSnap = (
    m: PainCompass,
    nowMs: number,
    events: Parameters<typeof lastCompassHitIndexes>[0],
    myId = 1,
  ) => {
    const keep = lastCompassHitIndexes(events, myId)
    events.forEach((e, i) => {
      if (keep.has(i) && e.from) m.addHit(nowMs, e.from[0], e.from[1], 100, 200)
    })
  }
  const hit = (id: number, from: [number, number, number], et?: number) =>
    ({ t: 'hit', id, target: 1, from, et }) as const

  it('two hits from one step show a single arc at the LAST attacker bearing', () => {
    const m = new PainCompass()
    feedSnap(m, 1000, [hit(2, [150, 200, 0], 8), hit(3, [100, 150, 0], 8)])
    const a = m.active(1000, 0)
    expect(a).toHaveLength(1)
    expect(a[0].angleDeg).toBeCloseTo(90, 5)
  })
  it('three hits from one step: the last origin wins, still one arc', () => {
    const m = new PainCompass()
    feedSnap(m, 1000, [hit(2, [150, 200, 0], 8), hit(3, [100, 150, 0], 8), hit(4, [50, 200, 0], 8)])
    const a = m.active(1000, 0)
    expect(a).toHaveLength(1)
    expect(Math.abs(a[0].angleDeg)).toBeCloseTo(180, 5)
  })
  it('hits from different steps in one snap still stack by direction', () => {
    const m = new PainCompass()
    feedSnap(m, 1000, [hit(2, [150, 200, 0], 8), hit(3, [100, 150, 0], 9)])
    expect(m.active(1000, 0)).toHaveLength(2)
  })
  it('an earlier same-step hit never touches an older arc (the 0/90 then 3/180 case)', () => {
    // Preexisting arcs 0 (step 6) and 90 (step 7); a new step delivers 3 then 180. The 3 hit is
    // invisible in the source (not the frame's last origin), so it must not merge into the 0
    // arc: the compass keeps 0 and 90 and adds 180 only.
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200) // 0 deg, an older step
    m.addHit(1000, 100, 150, 100, 200) // 90 deg, an older step
    feedSnap(m, 1100, [hit(2, [150, 203, 0], 8), hit(3, [50, 200, 0], 8)])
    const a = m.active(1100, 0)
    expect(a.map((e) => Math.round(e.angleDeg)).sort((x, y) => x - y)).toEqual([0, 90, 180])
  })
  it('mixed stamped and unstamped hits: the unstamped one never collapses', () => {
    const m = new PainCompass()
    feedSnap(m, 1000, [hit(2, [150, 200, 0], 8), hit(3, [100, 150, 0])]) // old server event: no et
    expect(m.active(1000, 0)).toHaveLength(2)
    const m2 = new PainCompass()
    feedSnap(m2, 1000, [hit(2, [150, 200, 0]), hit(3, [100, 150, 0])])
    expect(m2.active(1000, 0)).toHaveLength(2)
  })
  it('keeps wire order and ignores non-compass events and other victims when preselecting', () => {
    const events: import('../src/damage-direction').CompassEvent[] = [
      { t: 'fall', id: 1 },
      hit(2, [150, 200, 0], 8),
      { t: 'hit', id: 3, target: 9, from: [0, 0, 0], et: 8 }, // another victim: skipped
      hit(4, [50, 200, 0], 8),
      { t: 'kill', id: 2 },
    ]
    const keep = lastCompassHitIndexes(events, 1)
    expect([...keep].sort((x, y) => x - y)).toEqual([3]) // only the last eligible hit of step 8
    const m = new PainCompass()
    feedSnap(m, 1000, events)
    const a = m.active(1000, 0)
    expect(a).toHaveLength(1)
    expect(Math.abs(a[0].angleDeg)).toBeCloseTo(180, 5)
  })
})

describe('showsPainDirection (event filter)', () => {
  it('a hit on me from another player shows', () => {
    expect(showsPainDirection({ t: 'hit', id: 2, target: 1, from: [0, 0, 0] }, 1)).toBe(true)
  })
  it('a hit on someone else does not', () => {
    expect(showsPainDirection({ t: 'hit', id: 2, target: 3, from: [0, 0, 0] }, 1)).toBe(false)
  })
  it('self damage does not', () => {
    expect(showsPainDirection({ t: 'hit', id: 1, target: 1, from: [0, 0, 0] }, 1)).toBe(false)
  })
  it('fall damage has no hit event at all, so it never shows', () => {
    expect(showsPainDirection({ t: 'fall', id: 1 }, 1)).toBe(false)
  })
})

describe('pain compass pool and edges (review)', () => {
  it('keeps only the newest PAIN_POOL hits', () => {
    const m = new PainCompass()
    // distinct bearings 30 deg apart so nothing merges
    for (let i = 0; i < PAIN_POOL + 4; i++)
      m.addHit(
        1000 + i * 10,
        100 + Math.cos((i * 30 * Math.PI) / 180) * 50,
        200 + Math.sin((i * 30 * Math.PI) / 180) * 50,
        100,
        200,
      )
    const angles = m.active(2000, 0).map((e) => e.angleDeg)
    expect(angles).toHaveLength(PAIN_POOL)
    // the oldest hits are the ones dropped: the first survivor is hit 4 at bearing 120
    expect(angles[0]).toBeCloseTo(-120, 5)
  })
  it('merges a new hit within a few degrees into the existing entry instead of stacking', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200) // bearing 0
    m.addHit(1100, 150, 203, 100, 200) // ~3.4 deg away
    expect(m.active(1100, 0)).toHaveLength(1)
    expect(m.active(1100, 0)[0].opacity).toBeCloseTo(1, 5) // refreshed
    m.addHit(1200, 100, 100, 100, 200) // 90 deg away: a second entry
    expect(m.active(1200, 0)).toHaveLength(2)
  })
  it('returns the same empty array instance when nothing is active (no per-frame allocation)', () => {
    const m = new PainCompass()
    expect(m.active(1000, 0)).toBe(m.active(2000, 0))
  })
  it('wraps angles past +-180 and reads dead behind as 180', () => {
    const m = new PainCompass()
    m.addHit(
      1000,
      100 + Math.cos((200 * Math.PI) / 180) * 50,
      200 + Math.sin((200 * Math.PI) / 180) * 50,
      100,
      200,
    )
    // bearing 200, yaw 0: relative -160 wrapped
    expect(m.active(1000, 0)[0].angleDeg).toBeCloseTo(160, 5)
  })
  it('an entry at 1499 ms is still visible, gone at 1500', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200)
    expect(m.active(1000 + PAIN_FADE_MS - 1, 0)).toHaveLength(1)
    expect(m.active(1000 + PAIN_FADE_MS, 0)).toHaveLength(0)
  })
  it('clear() drops every entry (death/respawn)', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200)
    m.clear()
    expect(m.active(1000, 0)).toHaveLength(0)
  })
  it('a hit event without an origin shows no direction (old server, new client)', () => {
    expect(showsPainDirection({ t: 'hit', id: 2, target: 1 }, 1)).toBe(false)
  })
})
