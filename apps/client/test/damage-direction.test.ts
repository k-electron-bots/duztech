import { describe, expect, it } from 'vitest'
import { PAIN_FADE_MS, PAIN_POOL, PainCompass, showsPainDirection } from '../src/damage-direction'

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

describe('same-tick collapse (row 1.41, source one message per frame)', () => {
  // Source: dmg_take accumulates per frame and dmg_inflictor keeps the LAST inflictor
  // (basemonster.cpp:436-441), so the single per-frame Damage message shows ONE compass arc at
  // the last attacker's origin (player.cpp:7785-7824). The wire keeps one hit event per hit
  // (pinned in packages/sim/test/damage-direction-message.test.ts: health sums identical); the
  // collapse is the client compass projection only. main.ts passes the snap tick.
  it('two hits in one tick show a single arc at the LAST attacker bearing', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200, 7) // attacker due +x: bearing 0
    m.addHit(1000, 100, 150, 100, 200, 7) // attacker due +y: bearing 90, same tick
    const a = m.active(1000, 0)
    expect(a).toHaveLength(1)
    expect(a[0].angleDeg).toBeCloseTo(90, 5)
  })
  it('three hits in one tick: the last origin wins, still one arc', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200, 7) // bearing 0
    m.addHit(1000, 100, 150, 100, 200, 7) // bearing 90
    m.addHit(1000, 50, 200, 100, 200, 7) // bearing 180
    const a = m.active(1000, 0)
    expect(a).toHaveLength(1)
    expect(Math.abs(a[0].angleDeg)).toBeCloseTo(180, 5)
  })
  it('hits in different ticks still stack by direction', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200, 7) // bearing 0, tick 7
    m.addHit(1000, 100, 150, 100, 200, 8) // bearing 90, tick 8
    expect(m.active(1000, 0)).toHaveLength(2)
  })
  it('a hit without a tick never collapses (old server events keep stacking)', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200) // no tick
    m.addHit(1000, 100, 150, 100, 200, 7) // tick 7
    expect(m.active(1000, 0)).toHaveLength(2)
  })
  it('a same-tick hit through the near-merge path still lets the next same-tick hit replace it', () => {
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200, 6) // bearing 0, tick 6
    m.addHit(1100, 150, 203, 100, 200, 7) // ~3.4 deg away: near-merge refreshes, tick becomes 7
    m.addHit(1100, 100, 150, 100, 200, 7) // bearing 90, same tick 7: replaces
    const a = m.active(1100, 0)
    expect(a).toHaveLength(1)
    expect(a[0].angleDeg).toBeCloseTo(90, 5)
  })
  it('a near-merge into a non-tail arc still collapses the next same-tick hit into it', () => {
    // Regression: the tick-7 arc lives mid-stack after C refreshes an older entry; the next
    // tick-7 hit must still replace it, not stack a second tick-7 arc (source: one message per
    // frame, last inflictor origin).
    const m = new PainCompass()
    m.addHit(1000, 150, 200, 100, 200, 6) // bearing 0, tick 6
    m.addHit(1000, 100, 150, 100, 200, 7) // bearing 90, tick 7: a second, newer arc
    m.addHit(1100, 150, 203, 100, 200, 8) // ~3.4 deg from the OLDER arc: near-merge, non-tail
    m.addHit(1100, 50, 200, 100, 200, 8) // bearing 180, same tick 8
    const a = m.active(1100, 0)
    expect(a).toHaveLength(2)
    expect(a.map((e) => Math.round(e.angleDeg)).sort((x, y) => x - y)).toEqual([90, 180])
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
