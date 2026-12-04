import { describe, expect, it } from 'vitest'
import { updateDeadView } from '../src/dead-view'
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
]
const pose = (id: number) => {
  const p = players.find((x) => x.id === id)
  return p ? { pos: p.pos, yaw: 90, pitch: 0 } : null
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
  })
  it('exposes observer state for the debug accessor', () => {
    const { o } = run({}, 310, 1000)
    expect(o.mode).toBe('roam')
    expect(o.pos).toBeDefined()
    expect(o.target).toBeNull()
    expect(DYING_TIME_S).toBe(3)
  })
})
