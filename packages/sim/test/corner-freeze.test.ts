import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer, type UserCmd } from '../src/movement'

/**
 * Row 1.133, world-contact side: hull contact with WORLD geometry and the stuck state.
 * Live spectate lead 12-04: a player showed zero movement in all 8 directions for 30s+ near
 * (-928, 32) - the inside corner where two full-height walls meet over the lower floor
 * (z = -64), with a 50u ledge on one side and an open drop on another.
 *
 * Findings pinned here (pm_shared.cpp PM_FlyMove: an allSolid start trace zeroes the velocity, which also
 * cancels gravity frame by frame):
 * - a hull touching or penetrating either wall freezes TOTALLY: no movement in any direction and
 *   no gravity (suspended mid-air, never onGround);
 * - locomotion CANNOT enter that state: the mover stops 0.03125 (the trace epsilon) off the
 *   faces, and from the natural walk-in stop position the five open directions move freely and the three
 *   wall-facing directions stay put but GROUNDED (ordinary clipping, not the stuck state);
 * - so a player frozen at that corner arrived overlapped through a non-locomotion path (no
 *   push-out, row 1.133 VERIFIED) or was simply an idle bot - and chase/in-eye spectate inputs
 *   never move the observed player anyway (row 1.15).
 *
 * The reference engine exposes mp_flymove_method (default 0 = the classic clipping path these
 * pins describe); a non-default method is unmeasured and not ported.
 *
 * Mutation notes: zeroing DIST_EPSILON fails the walk-in pin (the player reaches flush and
 * freezes). Dropping the velocity zero in PM_FlyMove's allSolid branch is an EQUIVALENT mutant
 * here: the position never advances either way while overlapped, and spawn() rebuilds the move
 * state on the only escape (round restart), so no test can see it - kept for source fidelity.
 */
const bsp = loadArena().bsp
const FLOOR = -63.96875 // the corner's floor from a downward point ray (includes the 0.03125 inset)
const cmd = (yaw: number): UserCmd => ({
  forward: 1,
  side: 0,
  jump: false,
  duck: false,
  walk: false,
  yaw,
  pitch: 0,
})

const run = (start: [number, number, number], yaw: number, ticks: number) => {
  const m = newPlayerMove([...start], yaw)
  for (let i = 0; i < ticks; i++) stepPlayer(bsp, m, cmd(yaw), 250)
  return m
}

describe('1.133 wall-contact stuck (spectate lead 12-04, (-928, 32) corner)', () => {
  it('walking into the corner stops at the trace epsilon and never freezes; 5 directions move, 3 stay grounded', () => {
    // Approach the corner diagonally (the bot path): the mover stops with both faces at the
    // 0.03125 epsilon, standing on the ground.
    const m = run([-1000, -40, FLOOR], 45, 600)
    expect(m.pos[0]).toBeCloseTo(-928.031, 2)
    expect(m.pos[1]).toBeCloseTo(31.969, 2)
    expect(m.pos[2]).toBeCloseTo(FLOOR, 2)
    expect(m.onGround).toBe(true)
    // From the stop position the five open directions move (250 u/s for 1s; the shallow ones
    // slide along a wall). At this corner's face orientation the three wall-facing directions
    // (0/45/90) stay put but GROUNDED:
    // ordinary two-plane clipping, not the suspended stuck state - the spectate's "zero in all
    // 8" cannot come from walking into this corner.
    for (const yaw of [135, 180, 225, 270, 315]) {
      const out = run([m.pos[0], m.pos[1], m.pos[2]], yaw, 100)
      const d = Math.hypot(out.pos[0] - m.pos[0], out.pos[1] - m.pos[1])
      expect(d).toBeGreaterThan(5)
    }
    for (const yaw of [0, 45, 90]) {
      const blocked = run([m.pos[0], m.pos[1], m.pos[2]], yaw, 100)
      expect(Math.hypot(blocked.pos[0] - m.pos[0], blocked.pos[1] - m.pos[1])).toBeLessThan(1)
      expect(blocked.onGround).toBe(true)
    }
  })

  it('a hull exactly flush with the corner freezes totally: no movement, no gravity', () => {
    // Exact flush is not reachable by locomotion; it is the boundary of the stuck state.
    const m = run([-928, 32, FLOOR], 225, 300)
    expect(m.pos[0]).toBe(-928)
    expect(m.pos[1]).toBe(32)
    expect(m.pos[2]).toBe(FLOOR)
    expect(m.onGround).toBe(false) // suspended: allSolid zeroes velocity before it can settle
  })

  it('a hull penetrating the corner walls freezes totally', () => {
    const m = run([-927.5, 32.5, FLOOR], 225, 300)
    expect(m.pos[0]).toBe(-927.5)
    expect(m.pos[1]).toBe(32.5)
    expect(m.onGround).toBe(false)
  })

  it('the freeze suspends gravity: an overlapped hull in mid-air does not fall', () => {
    const idle: UserCmd = { ...cmd(0), forward: 0 }
    const m = newPlayerMove([-928, 32, 0], 0)
    for (let i = 0; i < 200; i++) stepPlayer(bsp, m, idle, 250)
    expect(m.pos[2]).toBe(0) // 2 s of gravity, no fall: PM_FlyMove allSolid zeroes vz every frame
    expect(m.onGround).toBe(false)
  })
})
