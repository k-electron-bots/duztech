import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hitMarkerFor, markerAfter } from '../src/shell'

// Row E11 (docs/fidelity-coverage.md List 4), replica side: the DELIVERY timing of hit
// feedback - when a server event becomes visible. The module semantics are pinned elsewhere
// (hitmarker windows and the stronger-wins rule in shell-hit.test.ts, flashOpacity/FLASH_MS
// in damage-flash.test.ts, the 1500 ms compass window in damage-direction.test.ts, feed life
// and restart survival in killfeed.test.ts + death-round-flow-timing.test.ts). This file pins
// the two delivery classes on the real main.ts wiring:
//
//  ARRIVAL class - painted synchronously in the ws message handler (handleEvent), not on a
//  rendered frame: the hitmarker, the damage flash, the hit sound, the feed entry push.
//  FRAME class - state updated at arrival, PAINTED on the next rendered frame: the feed's
//  innerHTML and the pain-compass segments (renderPainCompass(now) in the frame loop).
//
// So the latency from shot to feedback is: server tick (hit event emitted in the damage
// step, game.test.ts) -> next 20 Hz snap -> transport -> arrival-class effects at message
// dispatch, frame-class effects within one rendered frame. No queue waits for a frame.
// Classification: replica-side wiring pins + module timing. The reference presentation is
// closed-client (issue #53 placeholders); event timing server-side stays V-comparable.
// Row E11 stays UNCHECKED.

const SRC = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')

describe('E11 delivery classes', () => {
  it('handleEvent runs only from the snapshot message handler (arrival time)', () => {
    // One definition, one call site; the call site is the snap branch's event loop.
    expect(SRC.match(/handleEvent\(/g)).toHaveLength(2)
    expect(SRC).toMatch(/for \(const e of m\.events\) handleEvent\(e, m\)/)
  })

  it('arrival class: hitmarker, flash and hit sound are painted inside handleEvent', () => {
    const body = SRC.slice(SRC.indexOf('function handleEvent'))
    // showHitMarker has one definition and one call, and the call is in handleEvent.
    expect(SRC.match(/showHitMarker\(/g)).toHaveLength(2)
    expect(body).toMatch(/showHitMarker\(e\.group, e\.killed\)/)
    // The flash is set at arrival and expires on the FLASH_MS timer, not on a frame.
    expect(body).toMatch(/flashOpacity\(dmg\)[\s\S]{0,140}?FLASH_MS/)
    expect(body).toMatch(/sfx\.play\(hitSoundId\(e\.group\), 1\)/)
    // The feed entry is pushed at arrival (the paint is the frame class, below).
    expect(body).toMatch(/feed\.push\(/)
  })

  it('frame class: compass and feed paint run per frame from the arrival-updated state', () => {
    // renderPainCompass: one definition, one call, and the call takes the frame clock.
    expect(SRC.match(/renderPainCompass\(/g)).toHaveLength(2)
    expect(SRC).toMatch(/renderPainCompass\(now\)/)
    // The feed paint is preceded by the die-gated expiry (the only feed removal - #483).
    expect(SRC).toMatch(
      /while \(feed\.length &&[\s\S]{0,120}?\$ \('feed'\)\.innerHTML|\$\('feed'\)\.innerHTML = feed/,
    )
  })
})

describe('E11 feedback visible from the arrival instant', () => {
  // markerAfter is the state the arrival-class paint applies synchronously: the marker is
  // visible from the arrival millisecond for its full window, never frame-delayed.
  it.each([
    ['body', false, '#fff', 120],
    ['head', false, '#f33', 250],
    ['body', true, '#f33', 400],
  ] as const)('%s killed=%s shows at arrival for %d ms', (group, killed, color, ms) => {
    const t0 = 10_000
    const m = markerAfter(null, group, killed, t0)
    expect(m.color).toBe(color)
    expect(m.until).toBe(t0 + ms) // visible at t0, expires at t0 + window
    expect(hitMarkerFor(group, killed).ms).toBe(ms)
  })

  it('a weaker hit inside a stronger window changes nothing (no flicker back)', () => {
    const t0 = 10_000
    const kill = markerAfter(null, 'body', true, t0)
    expect(markerAfter(kill, 'body', false, t0 + 50)).toBe(kill)
    expect(markerAfter(kill, 'head', false, t0 + 50)).toBe(kill)
    // ...and after the window the next hit shows immediately.
    const next = markerAfter(kill, 'body', false, t0 + 500)
    expect(next.until).toBe(t0 + 500 + 120)
  })
})
