import { describe, expect, it } from 'vitest'
import { Game, LAG_COMP_WINDOW_TICKS, MAX_UNLAG_TICKS, INTERP_TICKS } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Issue #49, row 1.73 [R]: sv_maxunlag 0.5 s (50 ticks) + the 100 ms client interp (10 ticks) = 60-tick window.
// How the reference orders the interp add and the 0.5 s cap is engine code, not in the published sources: [R].
const Y0 = -500
const spots = { Z: Y0 - 120, A: Y0 - 60, B: Y0, C: Y0 + 60 } as const

/** Target walks Z -> A -> B -> C. The shooter fires at tick S with a viewTick N ticks old, aiming at `aimAt`. */
function shotAt(N: number, aimAt: keyof typeof spots, cap?: number): boolean {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const t = g.addPlayer(1, 'target', 'T')
  const s = g.addPlayer(2, 'shooter', 'CT')
  for (let i = 0; i < 80; i++) g.step() // past the deploy delay
  t.health = 100000
  s.move.pos = [-1450, Y0, -64]
  if (cap !== undefined) s.maxRewindTicks = cap
  const S = g.tick + 80
  const place = (tick: number) => {
    const y = tick <= S - 65 ? spots.Z : tick <= S - 40 ? spots.A : tick < S ? spots.B : spots.C
    t.move.pos = [-1500, y, -64]
    t.move.vel = [0, 0, 0]
  }
  while (g.tick + 1 < S) {
    place(g.tick + 1)
    g.step()
  }
  place(S)
  const e = g.eyePos(s)
  const dx = -1500 - e[0]
  const dy = spots[aimAt] - e[1]
  const dz = -64 + 50 - e[2]
  s.input = {
    ...s.input,
    fire: true,
    firePresses: 1,
    cmd: {
      ...s.input.cmd,
      yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
      pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
    },
    viewTick: S - N,
  }
  let hit = false
  for (const ev of g.step()) if (ev.t === 'hit' && ev.target === 1) hit = true
  return hit
}

describe('lag compensation window (#49)', () => {
  it('constants: 0.5 s + 100 ms interp', () => {
    expect(MAX_UNLAG_TICKS).toBe(50)
    expect(INTERP_TICKS).toBe(10)
    expect(LAG_COMP_WINDOW_TICKS).toBe(60)
  })

  it('a viewTick 55 ticks old rewinds the target to where it was then', () => {
    expect(shotAt(55, 'A')).toBe(true)
    expect(shotAt(55, 'B')).toBe(false)
  })

  it('a viewTick 70 ticks old is clamped to the 60-tick window', () => {
    expect(shotAt(70, 'A')).toBe(true) // clamped to 60 ticks back: the target was at A
    expect(shotAt(70, 'Z')).toBe(false) // not rewound the full 70
  })

  it('history stays bounded', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T')
    for (let i = 0; i < 400; i++) g.step()
    expect((g as unknown as { history: unknown[] }).history.length).toBe(LAG_COMP_WINDOW_TICKS + 1)
  })

  it('a per-player cap (server-measured latency) clamps an inflated viewTick', () => {
    // claims 55 ticks old but the measured latency allows 23: rewound only 23 -> target at B, not A
    expect(shotAt(55, 'B', 23)).toBe(true)
    expect(shotAt(55, 'A', 23)).toBe(false)
    // cap 60 allows the full claim
    expect(shotAt(55, 'A', 60)).toBe(true)
  })

  it('cap boundary: a claim exactly at the cap is honoured, one tick past it is clamped', () => {
    expect(shotAt(45, 'A', 45)).toBe(true) // 45 ticks back = phase A (S-64..S-40)
    expect(shotAt(46, 'A', 45)).toBe(true) // clamped to 45: still A
    expect(shotAt(46, 'Z', 45)).toBe(false)
    expect(shotAt(39, 'B', 39)).toBe(true)
    expect(shotAt(40, 'A', 39)).toBe(false) // clamped to 39 -> B, not A
  })

  it('a target that dies inside the window is dead in the rewound bodies (no hit on a corpse)', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const t = g.addPlayer(1, 'target', 'T')
    g.addPlayer(2, 'shooter', 'CT')
    for (let i = 0; i < 100; i++) g.step()
    t.alive = false
    g.step()
    const bodies = (
      g as unknown as { bodies(tick: number): { id: number; alive: boolean }[] }
    ).bodies(g.tick - 1)
    expect(bodies.find((b) => b.id === 1)?.alive).toBe(false)
  })

  it('range falloff is measured to the REWOUND body, not to where the victim stands now', () => {
    // The target stood 100 u from the shooter 30 ticks ago and has since moved ~2000 u away.
    const dmg = (still: boolean): number => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const t = g.addPlayer(1, 'target', 'T')
      const s = g.addPlayer(2, 'shooter', 'CT')
      for (let i = 0; i < 80; i++) g.step()
      t.health = 100000
      s.move.pos = [-600, Y0, -64]
      const S = g.tick + 80
      const place = (tick: number) => {
        t.move.pos = [still || tick < S - 5 ? -700 : -2700, Y0, -64]
        t.move.vel = [0, 0, 0]
        // Pin the shooter too: there is no floor under [-600, Y0], and 80 idle ticks let
        // gravity drop the shooter ~200 u into the void (the union envelope was fat enough
        // for the steep shot from below to still connect; the per-bone body is not).
        s.move.pos = [-600, Y0, -64]
        s.move.vel = [0, 0, 0]
      }
      while (g.tick + 1 < S) {
        place(g.tick + 1)
        g.step()
      }
      place(S)
      const e = g.eyePos(s)
      const tx = -700
      s.input = {
        ...s.input,
        fire: true,
        firePresses: 1,
        cmd: {
          ...s.input.cmd,
          // Calibrated 12-05: the seeded draw at the shot tick lands ~3u left of the centreline
          // aim; the lateral 3 recentres it on the per-bone torso (stomach 20 dmg at this tick).
          yaw: (Math.atan2(Y0 + 3 - e[1], tx - e[0]) * 180) / Math.PI,
          pitch: (-Math.atan2(-64 + 50 - e[2], Math.abs(tx - e[0])) * 180) / Math.PI,
        },
        viewTick: S - 20,
      }
      const before = t.health
      g.step()
      return before - t.health
    }
    const control = dmg(true) // never moved: damage at 100 u
    expect(control).toBeGreaterThan(0)
    expect(dmg(false)).toBe(control)
  })
})
