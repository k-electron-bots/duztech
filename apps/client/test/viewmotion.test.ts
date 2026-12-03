import { describe, expect, it } from 'vitest'
import { motionOffset, ViewMotionTracker } from '../src/viewmotion'

// Issue #53 slice 5: timed viewmodel motion for draw (deploy), reload and the AWP bolt cycle.
// Durations come from the sim weapon def (deployTicks, reload seconds, cycleTicks); the motion
// shapes themselves are [U] (closed reference client).

const me = (weapon: string, reloading = false) => ({ weapon, reloading })

describe('motionOffset', () => {
  it('is zero outside the motion window', () => {
    expect(motionOffset('draw', -1, 750)).toEqual({ dip: 0, roll: 0 })
    expect(motionOffset('draw', 750, 750)).toEqual({ dip: 0, roll: 0 })
  })
  it('draw starts fully dipped and rises to zero (monotonic)', () => {
    const a = motionOffset('draw', 0, 750).dip
    const b = motionOffset('draw', 375, 750).dip
    const c = motionOffset('draw', 749, 750).dip
    expect(a).toBeLessThan(b)
    expect(b).toBeLessThan(c)
    expect(c).toBeCloseTo(0, 1)
  })
  it('reload dips and rolls through the middle and returns to zero', () => {
    expect(motionOffset('reload', 0, 3050)).toEqual({ dip: 0, roll: 0 })
    const mid = motionOffset('reload', 1525, 3050)
    expect(mid.dip).toBeLessThan(0)
    expect(Math.abs(mid.roll)).toBeGreaterThan(0)
    expect(motionOffset('reload', 3049, 3050).dip).toBeCloseTo(0, 1)
  })
  it('bolt is a smaller roll pulse than reload', () => {
    const bolt = Math.abs(motionOffset('bolt', 730, 1460).roll)
    const reload = Math.abs(motionOffset('reload', 1525, 3050).roll)
    expect(bolt).toBeGreaterThan(0)
    expect(bolt).toBeLessThan(reload)
  })
})

describe('ViewMotionTracker', () => {
  it('a weapon appearing or changing starts a draw of deployTicks x 10 ms', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 1000, durationMs: 750 })
    t.onSnapshot(me('awp'), 2000)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 2000, durationMs: 1450 })
  })
  it('an unchanged weapon starts nothing', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    t.onSnapshot(me('m4a1'), 2000)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 1000, durationMs: 750 })
  })
  it('a reload start (false -> true) starts a reload of weapon.reload seconds', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    t.onSnapshot(me('m4a1', true), 2000)
    expect(t.current()).toEqual({ kind: 'reload', startMs: 2000, durationMs: 3050 })
    // Holding the flag does not restart it.
    t.onSnapshot(me('m4a1', true), 2100)
    expect(t.current()).toEqual({ kind: 'reload', startMs: 2000, durationMs: 3050 })
  })
  it('the reload flag clearing ends the reload motion', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    t.onSnapshot(me('m4a1', true), 2000)
    t.onSnapshot(me('m4a1', false), 3000)
    expect(t.current()).toBeNull()
  })
  it('a weapon change during a reload replaces it with the draw', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1', true), 2000)
    t.onSnapshot(me('usp', true), 2100)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 2100, durationMs: 750 })
  })
  it('startShot bolts only the AWP, for its full 146-tick cycle', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('awp'), 1000)
    t.startShot('awp', 5000)
    expect(t.current()).toEqual({ kind: 'bolt', startMs: 5000, durationMs: 1460 })
    t.startShot('m4a1', 6000)
    expect(t.current()).toEqual({ kind: 'bolt', startMs: 5000, durationMs: 1460 })
  })
  it('death then respawn with the SAME weapon restarts the draw (state resets while dead)', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    t.onSnapshot(undefined, 2000) // dead
    expect(t.current()).toBeNull()
    t.onSnapshot(me('m4a1'), 3000) // respawned, same weapon
    expect(t.current()).toEqual({ kind: 'draw', startMs: 3000, durationMs: 750 })
  })
  it('a round restart (undefined between rounds) restarts the draw on the next alive snapshot', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('awp'), 1000)
    t.onSnapshot(undefined, 5000) // round over / not playing
    t.onSnapshot(me('awp'), 9000) // new round, same weapon
    expect(t.current()).toEqual({ kind: 'draw', startMs: 9000, durationMs: 1450 })
  })
  it('the knife never draws', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('knife'), 1000)
    expect(t.current()).toBeNull()
    t.onSnapshot(me('knife'), 2000)
    expect(t.current()).toBeNull()
  })
  it('a reload flag on a weapon with reload 0 starts nothing', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('knife'), 1000)
    t.onSnapshot(me('knife', true), 2000) // knife reload is 0 s
    expect(t.current()).toBeNull()
  })
  it('the reload flag clearing leaves an active draw alone', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1', true), 2000) // weapon change adopts the flag; motion is the draw
    t.onSnapshot(me('m4a1', false), 2100) // flag clears, but only a reload motion would end
    expect(t.current()).toEqual({ kind: 'draw', startMs: 2000, durationMs: 750 })
  })
  it('an expired motion reads as null, exactly at the boundary too', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1'), 1000)
    expect(t.current(1749)).not.toBeNull()
    expect(t.current(1750)).toBeNull() // start 1000 + 750 draw
    expect(t.current(2000)).toBeNull()
  })
})
