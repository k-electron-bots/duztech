import { describe, expect, it } from 'vitest'
import { motionOffset, ViewMotionTracker } from '../src/viewmotion'

// Issue #53 slice 5: timed viewmodel motion for draw (deploy), reload and the AWP bolt cycle.
// Durations come from the sim weapon def (deployTicks, reload seconds, cycleTicks); the motion
// shapes themselves are [U] (closed reference client).

const me = (weapon: string, reloading = false, silenced = false) => ({
  weapon,
  reloading,
  silenced,
})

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
  it('attach/detach pulse twice across the window and settle at zero', () => {
    expect(motionOffset('attach', -1, 3130)).toEqual({ dip: 0, roll: 0 })
    expect(motionOffset('attach', 3130, 3130)).toEqual({ dip: 0, roll: 0 })
    const q1 = motionOffset('attach', 3130 / 8, 3130)
    const q3 = motionOffset('attach', (5 * 3130) / 8, 3130)
    expect(q1.dip).toBeLessThan(0) // first screw pulse dips
    expect(q3.dip).toBeLessThan(0) // second pulse dips too
    expect(Math.sign(q1.roll)).not.toBe(Math.sign(q3.roll)) // the pulses work in opposite rolls
    // Two pulses, not one: the dip returns to ~0 at the window midpoint (a single-pulse sin(pi x)
    // dip is at full amplitude there).
    expect(motionOffset('attach', 3130 / 2, 3130).dip).toBeCloseTo(0, 1)
    expect(motionOffset('detach', 3130 - 1, 3130).dip).toBeCloseTo(0, 1)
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
  it('a silencer attach edge starts the attach motion for the USP toggle time (3.13 s [R])', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp'), 1000)
    t.onSnapshot(me('usp', false, true), 2000)
    expect(t.current()).toEqual({ kind: 'attach', startMs: 2000, durationMs: 3130 })
  })
  it('a silencer detach edge starts the detach motion for the M4A1 toggle time (2.0 s [R])', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('m4a1', false, true), 1000) // appears silenced: draw only
    t.onSnapshot(me('m4a1', false, false), 2000)
    expect(t.current()).toEqual({ kind: 'detach', startMs: 2000, durationMs: 2000 })
  })
  it('a weapon appearing already silenced draws instead of attaching', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp', false, true), 1000)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 1000, durationMs: 750 })
  })
  it('a silenced weapon that keeps arriving silenced never false-starts an attach', () => {
    // Pins the silenced carry on the weapon-CHANGE branch: without it the second identical
    // snapshot reads as a silenced edge and starts a phantom 3.13 s attach over the draw.
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp', false, true), 1000) // appears silenced: draw
    t.onSnapshot(me('usp', false, true), 1100) // identical state: still the draw
    expect(t.current()).toEqual({ kind: 'draw', startMs: 1000, durationMs: 750 })
  })
  it('a steady silenced state restarts nothing', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp'), 1000)
    t.onSnapshot(me('usp', false, true), 2000)
    t.onSnapshot(me('usp', false, true), 2100)
    t.onSnapshot(me('usp', false, true), 2200)
    expect(t.current()).toEqual({ kind: 'attach', startMs: 2000, durationMs: 3130 })
  })
  it('a toggle landing on the same snap as a reload start does not lose the reload flag', () => {
    // Pins the reloading carry inside the silenced-edge branch: without it, repeating the
    // silenced+reloading snapshot reads as a reload RISING edge and the reload motion replaces
    // the attach.
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp'), 1000) // unsilenced, not reloading
    t.onSnapshot(me('usp', true, true), 2000) // toggle + reload start on the same snap
    expect(t.current()).toEqual({ kind: 'attach', startMs: 2000, durationMs: 3130 })
    t.onSnapshot(me('usp', true, true), 2100) // same state: no reload rising edge
    expect(t.current()).toEqual({ kind: 'attach', startMs: 2000, durationMs: 3130 })
  })
  it('death resets the silenced state: the same gun still silenced draws fresh', () => {
    const t = new ViewMotionTracker()
    t.onSnapshot(me('usp', false, true), 1000)
    t.onSnapshot(undefined, 2000)
    t.onSnapshot(me('usp', false, true), 3000)
    expect(t.current()).toEqual({ kind: 'draw', startMs: 3000, durationMs: 750 })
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

describe('knife swing/stab motion (row 1.166; [U] shapes, recorded interpretations)', () => {
  it('startSwing sets a 350 ms swing and a 1000 ms stab (sim refire cadences)', () => {
    const t = new ViewMotionTracker()
    t.startSwing(false, 1000)
    expect(t.current(1000)).toEqual({ kind: 'swing', startMs: 1000, durationMs: 350 })
    expect(t.current(1350)).toBeNull()
    t.startSwing(true, 2000)
    expect(t.current(2000)).toEqual({ kind: 'stab', startMs: 2000, durationMs: 1000 })
  })

  it('the swing roll sweeps from +SWING_ROLL to -SWING_ROLL through the run', () => {
    const at = (x: number) => motionOffset('swing', x * 350, 350)
    expect(at(0).roll).toBeCloseTo(0.9, 5)
    expect(at(0.5).roll).toBeCloseTo(0, 5)
    expect(at(0.999).roll).toBeLessThan(-0.8)
    expect(at(0).dip).toBeCloseTo(0, 5) // zero endpoints, like every motion
    expect(at(0.5).dip).toBeCloseTo(-5, 5) // deepest mid-run
  })

  it('the stab holds its thrust through the middle and recovers by the end', () => {
    const at = (x: number) => motionOffset('stab', x * 1000, 1000)
    expect(at(0).dip).toBeCloseTo(0, 5)
    expect(at(0.5).dip).toBeCloseTo(-8, 5) // sin^2 peaks mid-run
    expect(at(0.25).dip).toBeCloseTo(-4, 5) // sin^2(pi/4) = 0.5
    expect(at(0.999).dip).toBeCloseTo(0, 1)
  })
})
