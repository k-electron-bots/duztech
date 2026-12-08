import { describe, expect, it } from 'vitest'
import {
  DEAD_TARGET_DROP_S,
  DYING_TIME_S,
  FOLLOW_COOLDOWN_S,
  INPUT_COOLDOWN_S,
  Observer,
  type ObsPlayer,
  SPEC_ACCELERATE,
  SPEC_MAX_SPEED,
  SPEC_STOP_SPEED,
} from '../src/observer'
import { ACCELERATE, STOP_SPEED } from '@duztech/sim'

// Rows 1.89/1.15, source: reference dll observer.cpp + player.cpp (StartDeathCam/StartObserver) +
// pm_shared.cpp PM_SpectatorMove. The first mode is OBS_ROAMING (m_iObserverLastMode init), jump
// cycles chase -> in-eye -> roaming, attack/attack2 cycle the target over ANY living player
// (mp_forcecamera 0), a dead chase target is dropped 2 s after it dies, inputs are throttled to
// 0.2 s and target searches to 0.25 s. Map-overview modes are not ported (skipped in the cycle).
const P = (id: number, alive = true, team: 'T' | 'CT' = 'CT'): ObsPlayer => ({
  id,
  alive,
  team,
  pos: [id * 100, 0, 0],
})
const none = { jump: false, attack: false, attack2: false, forward: 0, side: 0, yaw: 0, pitch: 0 }
const MY = 1
// The original reads button PRESSES (edges, m_afButtonPressed): release a hair before, then press.
const tap = (o: Observer, t: number, inp: typeof none, ps: ObsPlayer[]) => {
  o.think(t - 0.0005, 0.01, none, ps, MY)
  o.think(t, 0.01, inp, ps, MY)
}
const players = (...alive: number[]) => [
  P(MY, false),
  ...alive.map((id) => P(id, true, id % 2 ? 'T' : 'CT')),
]

describe('observer start', () => {
  it('starts roaming at the death origin with no target', () => {
    const o = new Observer()
    o.start(0, [5, 6, 7])
    expect(o.mode).toBe('roam')
    expect(o.target).toBeNull()
    expect(o.pos).toEqual([5, 6, 7])
  })
  it('remembers the last mode across deaths', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    tap(o, 1, { ...none, jump: true }, players(2)) // roam -> chase
    expect(o.mode).toBe('chase')
    o.start(100, [9, 9, 9])
    expect(o.mode).toBe('chase')
    expect(o.target).toBe(2)
    expect(o.pos).toEqual([200, 0, 0]) // moved to the target on SetMode
  })
  it('the dying time is mp_dying_time 3.0 s', () => {
    expect(DYING_TIME_S).toBe(3)
  })
})

describe('jump cycles modes', () => {
  it('roam -> chase -> in-eye -> roam -> chase (map modes skipped), throttled to 0.2 s', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3)
    const modes: string[] = []
    let t = 1
    for (let i = 0; i < 4; i++) {
      tap(o, t, { ...none, jump: true }, ps)
      modes.push(o.mode)
      t += INPUT_COOLDOWN_S + 0.01
    }
    expect(modes).toEqual(['chase', 'ineye', 'roam', 'chase'])
  })
  it('a second jump inside 0.2 s is ignored', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    tap(o, 1, { ...none, jump: true }, players(2))
    tap(o, 1 + INPUT_COOLDOWN_S - 0.01, { ...none, jump: true }, players(2))
    expect(o.mode).toBe('chase')
    tap(o, 1 + INPUT_COOLDOWN_S, { ...none, jump: true }, players(2))
    expect(o.mode).toBe('ineye')
  })
  it('with nobody alive, chase falls back to roam but remembers chase as the last mode', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    tap(o, 1, { ...none, jump: true }, players())
    expect(o.mode).toBe('roam')
    o.start(50, [0, 0, 0])
    expect(o.mode).toBe('roam')
  })
})

describe('attack / attack2 cycle the target over any living player', () => {
  it('forward in id order across both teams, wrapping, skipping the dead and self', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = [P(1, false), P(2, true, 'T'), P(3, false), P(4, true, 'CT'), P(5, true, 'T')]
    o.track(-100, ps) // 3 died long ago: an observer, not a valid target
    tap(o, 1, { ...none, jump: true }, ps) // chase, first target
    expect(o.target).toBe(2)
    const seen: (number | null)[] = []
    let t = 2
    for (let i = 0; i < 4; i++) {
      tap(o, t, { ...none, attack: true }, ps)
      seen.push(o.target)
      t += FOLLOW_COOLDOWN_S + 0.01
    }
    expect(seen).toEqual([4, 5, 2, 4])
  })
  it('attack2 goes backwards', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3, 4)
    tap(o, 1, { ...none, jump: true }, ps)
    expect(o.target).toBe(2)
    tap(o, 2, { ...none, attack2: true }, ps)
    expect(o.target).toBe(4)
  })
  it('target searches are throttled to 0.25 s', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3, 4)
    tap(o, 1, { ...none, jump: true }, ps) // search at t=1 -> target 2
    tap(o, 1.21, { ...none, attack: true }, ps) // input ok (0.2) but follow cooldown 0.25 not over
    expect(o.target).toBe(2)
    tap(o, 1.26, { ...none, attack: true }, ps) // the 1.21 click re-armed the 0.2 s input cooldown
    expect(o.target).toBe(2)
    tap(o, 1.42, { ...none, attack: true }, ps)
    expect(o.target).toBe(3)
  })
  it('attack in roaming mode moves the observer to the target but stays roaming', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(1, 0.01, { ...none, attack: true }, players(2, 3), MY)
    expect(o.mode).toBe('roam')
    expect(o.pos).toEqual([200, 0, 0])
  })
})

describe('a dead chase target', () => {
  it('is kept for 2 s after it dies, then replaced; none left means roam, and it comes back to chase when someone is alive', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(1, 0.01, { ...none, jump: true }, players(2, 3), MY)
    expect(o.target).toBe(2)
    const dead2 = [P(MY, false), P(2, false), P(3, true)]
    o.think(5, 0.01, none, dead2, MY) // 2 just seen dead
    expect(o.target).toBe(2)
    o.think(5 + DEAD_TARGET_DROP_S - 0.01, 0.01, none, dead2, MY)
    expect(o.target).toBe(2)
    o.think(5 + DEAD_TARGET_DROP_S + 0.3, 0.01, none, dead2, MY)
    expect(o.target).toBe(3)
    const allDead = [P(MY, false), P(2, false), P(3, false)]
    o.think(20, 0.01, none, allDead, MY) // 3 just seen dead
    o.think(22.5, 0.01, none, allDead, MY)
    expect(o.target).toBe(3) // dropped at 2 s, but the corpse is still a valid pick until it observes
    o.think(20 + DYING_TIME_S + 0.1, 0.01, none, allDead, MY)
    expect(o.mode).toBe('roam')
    o.think(24, 0.01, none, [P(MY, false), P(2, false), P(3, false), P(6, true)], MY)
    expect(o.mode).toBe('chase')
    expect(o.target).toBe(6)
  })
})

describe('roaming movement (PM_SpectatorMove)', () => {
  const run = (frames: number, inp: Partial<typeof none>, o = new Observer()) => {
    if (o.mode !== 'roam' || o.pos.every((v) => v === 0)) o.start(0, [0, 0, 0])
    for (let i = 0; i < frames; i++)
      o.think(10 + i * 0.01, 0.01, { ...none, ...inp }, players(), MY)
    return o
  }
  it('accelerates along the view direction up to spectatormaxspeed 500', () => {
    const o = run(300, { forward: 1 })
    expect(Math.hypot(...(o.vel as [number, number, number]))).toBeGreaterThan(300)
    expect(Math.hypot(...(o.vel as [number, number, number]))).toBeLessThanOrEqual(
      SPEC_MAX_SPEED + 1e-6,
    )
    expect(o.pos[0]).toBeGreaterThan(100)
  })
  it('pitch steers vertically (forward is the full view vector, no collision)', () => {
    const o = run(100, { forward: 1, pitch: -45 })
    expect(o.pos[2]).toBeGreaterThan(50)
  })
  it('with no keys the origin does not advance and friction bleeds the velocity (the original early return)', () => {
    const o = run(100, { forward: 1 })
    const p0 = [...o.pos]
    for (let i = 0; i < 50; i++) o.think(20 + i * 0.01, 0.01, none, players(), MY)
    expect(o.pos).toEqual(p0)
    expect(Math.hypot(...(o.vel as [number, number, number]))).toBeLessThan(100)
  })
})

describe('boundary and detail pins', () => {
  it('drops a dead target exactly at 2.0 s, not after', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(1, 0.01, { ...none, jump: true }, players(2, 3), MY)
    const dead2 = [P(MY, false), P(2, false), P(3, true)]
    o.think(5, 0.01, none, dead2, MY)
    o.think(7, 0.01, none, dead2, MY)
    expect(o.target).toBe(3)
  })
  it('a target search is allowed exactly 0.25 s after the last one', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3, 4)
    tap(o, 1, { ...none, jump: true }, ps)
    tap(o, 1.25, { ...none, attack: true }, ps)
    expect(o.target).toBe(3)
  })
  it('spectator friction is 1.5 x friction 4 on max(speed, stopspeed) per frame', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    for (let i = 0; i < 100; i++)
      o.think(10 + i * 0.01, 0.01, { ...none, forward: 1 }, players(), MY)
    const s0 = Math.hypot(...(o.vel as [number, number, number]))
    o.think(20, 0.01, none, players(), MY)
    const s1 = Math.hypot(...(o.vel as [number, number, number]))
    expect(s1).toBeCloseTo(s0 - 4 * 1.5 * Math.max(s0, 100) * 0.01, 6)
  })
  it('returns to the remembered in-eye mode (not chase) when someone is alive again', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    tap(o, 1, { ...none, jump: true }, players(2))
    tap(o, 2, { ...none, jump: true }, players(2))
    expect(o.mode).toBe('ineye')
    const dead = [P(MY, false), P(2, false)]
    o.think(5, 0.01, none, dead, MY)
    o.think(5 + DYING_TIME_S + 0.1, 0.01, none, dead, MY)
    expect(o.mode).toBe('roam')
    o.think(9, 0.01, none, [P(MY, false), P(2, false), P(6, true)], MY)
    expect(o.mode).toBe('ineye')
  })
  it('never picks itself even if listed alive', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(1, 0.01, { ...none, jump: true }, [P(MY, true), P(3, true)], MY)
    expect(o.target).toBe(3)
    o.think(2, 0.01, { ...none, attack: true }, [P(MY, true), P(3, true)], MY)
    expect(o.target).toBe(3)
  })
})

describe('press edges, not held buttons', () => {
  it('a held jump cycles the mode once, not every 0.2 s', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3)
    for (let i = 0; i < 20; i++) o.think(1 + i * 0.21, 0.01, { ...none, jump: true }, ps, MY)
    expect(o.mode).toBe('chase')
  })
  it('a button already held at death (mid-spray, bunny hop) gives no edge', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0], { jump: true, attack: true, attack2: false })
    const ps = players(2, 3)
    o.think(1, 0.01, { ...none, jump: true, attack: true }, ps, MY)
    expect(o.mode).toBe('roam')
    expect(o.pos).toEqual([0, 0, 0])
    tap(o, 2, { ...none, jump: true }, ps)
    expect(o.mode).toBe('chase')
  })
  it('a press swallowed by the 0.2 s cooldown is lost, not queued', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2)
    tap(o, 1, { ...none, jump: true }, ps)
    tap(o, 1.1, { ...none, jump: true }, ps)
    o.think(1.3, 0.01, { ...none, jump: true }, ps, MY) // still held from the lost press
    expect(o.mode).toBe('chase')
  })
})

describe('spectator movevars match the player movement constants', () => {
  it('stopspeed 75 and accelerate 5', () => {
    expect(SPEC_STOP_SPEED).toBe(STOP_SPEED)
    expect(SPEC_ACCELERATE).toBe(ACCELERATE)
  })
})

describe('start resets the previous life', () => {
  it('forgets the old target and follow state', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    tap(o, 1, { ...none, jump: true }, players(2, 3))
    expect(o.target).toBe(2)
    o.start(50, [0, 0, 0]) // lastMode chase, cached players still alive: searches from self
    expect(o.target).toBe(2)
    const dead = [P(MY, false), P(2, false), P(3, true)]
    o.think(51, 0.01, none, dead, MY)
    o.think(54, 0.01, none, dead, MY)
    expect(o.target).toBe(3)
  })
  it('a new life searches from itself, not from the old target', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = players(2, 3, 4)
    tap(o, 1, { ...none, jump: true }, ps)
    tap(o, 2, { ...none, attack: true }, ps)
    expect(o.target).toBe(3)
    o.start(50, [0, 0, 0])
    expect(o.target).toBe(2)
  })
})

// Row 1.185, source: observer.cpp Observer_IsValidTarget. A player is a valid spectate target
// unless it is itself an observer (GetObserverMode != OBS_NONE) or has EF_NODRAW. A freshly dead
// player is neither until StartObserver runs mp_dying_time (3.0 s) after death, so the corpse is
// still a valid target for Observer_FindNextPlayer and the Observer_SetMode re-check in that window.
describe('dying-window corpses are valid targets (Observer_IsValidTarget)', () => {
  it('attack can pick a player that died less than mp_dying_time ago', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = [P(MY, false), P(2, false), P(3, false)]
    o.think(10, 0.01, none, [P(MY, false), P(2, true), P(3, true)], MY) // both alive
    o.think(11, 0.01, none, ps, MY) // 2 and 3 just seen dead
    o.think(12, 0.01, { ...none, attack: true }, ps, MY)
    expect(o.target).toBe(2)
  })
  it('a corpse that died mp_dying_time ago or more is an observer and is skipped', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = [P(MY, false), P(2, false), P(3, true)]
    o.think(1, 0.01, none, [P(MY, false), P(2, true), P(3, true)], MY)
    o.think(2, 0.01, none, ps, MY) // 2 seen dead at t=2
    o.think(2 + DYING_TIME_S + 0.1, 0.01, { ...none, attack: true }, ps, MY)
    expect(o.target).toBe(3)
  })
  it('players already dead before this observer died are not valid targets', () => {
    const o = new Observer()
    o.track(0, [P(MY, true), P(2, false), P(3, true)])
    o.start(60, [0, 0, 0])
    o.think(60, 0.01, { ...none, attack: true }, [P(MY, false), P(2, false), P(3, true)], MY)
    expect(o.target).toBe(3)
  })
  it('a player who dies, respawns and dies again gets a fresh window from the second death (track clears on alive)', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(10, 0.01, none, [P(MY, false), P(2, false), P(3, true)], MY) // 2 dies at 10
    o.think(20, 0.01, none, [P(MY, false), P(2, true), P(3, true)], MY) // alive again
    o.think(30, 0.01, none, [P(MY, false), P(2, false), P(3, true)], MY) // dies again at 30
    o.think(31, 0.01, { ...none, attack: true }, [P(MY, false), P(2, false), P(3, false)], MY)
    expect(o.target).toBe(2) // 1 s after the second death: still valid
  })
  it('the second-death window still closes at mp_dying_time', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(10, 0.01, none, [P(MY, false), P(2, false), P(3, true)], MY)
    o.think(20, 0.01, none, [P(MY, false), P(2, true), P(3, true)], MY)
    o.think(30, 0.01, none, [P(MY, false), P(2, false), P(3, false)], MY)
    o.think(33.1, 0.01, { ...none, attack: true }, [P(MY, false), P(2, false), P(3, false)], MY)
    expect(o.target).toBeNull() // both are observers by now: nothing valid
  })
  it('a player first seen already dead gets a fresh window (no death time is available)', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.think(50, 0.01, { ...none, attack: true }, [P(MY, false), P(2, false)], MY)
    expect(o.target).toBe(2)
  })
})
