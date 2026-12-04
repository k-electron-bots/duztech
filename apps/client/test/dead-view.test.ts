import { describe, expect, it } from 'vitest'
import { deadObserverInput, updateDeadView } from '../src/dead-view'
import { DYING_TIME_S, Observer, type ObserverInput } from '../src/observer'

// Drives the real main.ts wiring (rows 1.89/1.15): death cam, then observer modes, with the
// client's pitch convention (negative = up). Reproduces the 12-04 live QA failure: the camera
// froze at the death pose and look-up + W flew DOWN.
const none: ObserverInput = {
  jump: false,
  attack: false,
  attack2: false,
  forward: 0,
  side: 0,
  yaw: 0,
  pitch: 0,
}
const players = [
  { id: 1, alive: false, team: 'CT' as const, pos: [100, 0, 0] as [number, number, number] },
  { id: 2, alive: true, team: 'T' as const, pos: [500, 0, 64] as [number, number, number] },
  { id: 3, alive: true, team: 'CT' as const, pos: [900, 0, 32] as [number, number, number] },
]
const pose = (id: number) => {
  const p = players.find((x) => x.id === id)
  return p ? { pos: p.pos, yaw: 90, pitch: 0, ducked: id === 3 } : null
}
const run = (inp: Partial<ObserverInput> = {}, frames: number, startMs: number) => {
  const o = new Observer()
  let on = false
  let view = null as null | ReturnType<typeof updateDeadView>['view']
  for (let f = 0; f < frames; f++) {
    const r = updateDeadView(o, on, {
      nowMs: startMs + f * 10,
      dtSec: 0.01,
      deadAtMs: startMs,
      deathPos: [100, 0, 0],
      input: { ...none, ...inp },
      players,
      myId: 1,
      targetPose: pose,
    })
    view = r.view
    on = r.on
  }
  return { o, view: view as NonNullable<typeof view> }
}

describe('dead view wiring', () => {
  it('shows the death cam for 3.0 s, then free-roams from the death spot at eye height', () => {
    expect(run({}, 299, 1000).view.kind).toBe('deathcam')
    const r = run({}, 310, 1000)
    expect(r.view.kind).toBe('roam')
    expect(r.view.pos[2]).toBeGreaterThan(10) // eye height, not inside the floor
    expect(r.view.pos[0]).toBeCloseTo(100, 5)
  })
  it('look up (negative pitch) + W flies UP, and the camera looks up', () => {
    const r = run({ forward: 1, pitch: -45 }, 400, 1000)
    expect(r.view.pos[2]).toBeGreaterThan(64)
    expect(r.view.dir[2]).toBeGreaterThan(0)
  })
  it('look down (positive pitch) + W flies down', () => {
    const r = run({ forward: 1, pitch: 45 }, 400, 1000)
    expect(r.view.pos[2]).toBeLessThan(0)
  })
  it('jump cycles to chase behind the target, click cycles to in-eye', () => {
    const o = new Observer()
    let on = false
    const step = (ms: number, inp: Partial<ObserverInput>) =>
      updateDeadView(o, on, {
        nowMs: ms,
        dtSec: 0.01,
        deadAtMs: 0,
        deathPos: [100, 0, 0],
        input: { ...none, ...inp },
        players,
        myId: 1,
        targetPose: pose,
      })
    // 3.1 s in: roaming
    let r = step(3100, {})
    on = r.on
    r = step(3200, { jump: true })
    on = r.on
    r = step(3210, {})
    on = r.on
    expect(r.view.kind).toBe('chase')
    expect(r.view.target).toBe(2)
    expect(r.view.pos[1]).toBeLessThan(0) // behind the target (target yaw 90 faces +y)
    r = step(3500, { jump: true })
    on = r.on
    r = step(3510, {})
    expect(r.view.kind).toBe('ineye')
    expect(r.view.pos).toEqual([500, 0, 64 + 53])
    expect(r.view.dir[0]).toBeCloseTo(0, 5) // chase dir points at the target from behind
  })
  it('exposes observer state for the debug accessor', () => {
    const { o } = run({}, 310, 1000)
    expect(o.mode).toBe('roam')
    expect(o.pos).toBeDefined()
    expect(o.target).toBeNull()
    expect(DYING_TIME_S).toBe(3)
  })
})

describe('review pins', () => {
  it('in-eye over a DUCKED target sits at the ducked eye height', () => {
    const o = new Observer()
    let on = false
    const step = (ms: number, inp: Partial<ObserverInput>) => {
      const r = updateDeadView(o, on, {
        nowMs: ms,
        dtSec: 0.01,
        deadAtMs: 0,
        deathPos: [100, 0, 0],
        input: { ...none, ...inp },
        players: [
          ...players,
          {
            id: 3,
            alive: true,
            team: 'CT' as const,
            pos: [900, 0, 32] as [number, number, number],
          },
        ],
        myId: 1,
        targetPose: pose,
      })
      on = r.on
      return r
    }
    step(3100, {})
    // cycle target to 3, then in-eye
    step(3200, { jump: true }) // search at 3.2 s arms the 0.25 s follow cooldown
    step(3500, { attack: true }) // from 2 -> 3
    expect(o.target).toBe(3)
    step(3800, { jump: true })
    step(3810, {})
    expect(o.mode).toBe('ineye')
    const r = step(3820, {})
    expect(r.view.pos).toEqual([900, 0, 32 + 30])
  })
  it('deadObserverInput passes pitch through with no sign flip', () => {
    const si = { jump: false, fire: false, forward: 1, side: 0 }
    expect(deadObserverInput(si, false, 10, -45).pitch).toBe(-45)
    expect(deadObserverInput(si, true, 10, 30)).toEqual({
      jump: false,
      attack: false,
      attack2: true,
      forward: 1,
      side: 0,
      yaw: 10,
      pitch: 30,
    })
  })
  it('clicks during the death cam never reach the observer', () => {
    const o = new Observer()
    const r = updateDeadView(o, false, {
      nowMs: 1000,
      dtSec: 0.01,
      deadAtMs: 0,
      deathPos: [100, 0, 0],
      input: { ...none, jump: true, attack: true, attack2: true },
      players,
      myId: 1,
      targetPose: pose,
    })
    expect(r.view.kind).toBe('deathcam')
    expect(r.on).toBe(false)
    expect(o.mode).toBe('roam') // untouched
    expect(o.target).toBeNull()
  })
  it('a round restart (alive again, then a new death) restarts the observer cleanly', () => {
    const r1 = run({}, 310, 1000)
    expect(r1.o.mode).toBe('roam')
    // main.ts sets observerOn = false when alive again; the next death starts fresh
    const r2 = updateDeadView(r1.o, false, {
      nowMs: 6000,
      dtSec: 0.01,
      deadAtMs: 5000,
      deathPos: [300, 0, 0],
      input: none,
      players,
      myId: 1,
      targetPose: pose,
    })
    expect(r2.view.kind).toBe('deathcam')
    expect(r2.on).toBe(false)
  })
})
