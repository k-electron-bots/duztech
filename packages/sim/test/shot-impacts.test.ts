import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Issue #53 slice 6: the shot event reports world-impact points so the client can place a
// decal/puff where a bullet STOPS in the world. Player hits and lost rays report nothing.
const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  return { g, a, b }
}
const aimAt = (
  g: Game,
  from: number,
  to: number,
  dzAim = 64,
  lateral = 0,
): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] + lateral - e[1]
  const dz = t.move.pos[2] + dzAim - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}
const fireOnce = (g: Game, p: { input: PlayerInput }, cmd: Partial<PlayerInput['cmd']>) => {
  p.input = { ...p.input, fire: true, cmd: { ...p.input.cmd, ...cmd } }
  const shots = g.step().filter((e): e is Extract<GameEvent, { t: 'shot' }> => e.t === 'shot')
  p.input = { ...p.input, fire: false }
  return shots
}

describe('shot event world-impact reporting (#53 slice 6)', () => {
  it('a USP (pen 1) shot into statue A stops at its near face: one worldHit, at === ends[0], dir is the ray', () => {
    const { g, b } = mk()
    b.move.pos = [-2400, -496, -64]
    for (let i = 0; i < 80; i++) g.step() // past the deploy delay
    const shots = fireOnce(g, b, { yaw: 0, pitch: 0 })
    expect(shots.length).toBe(1)
    const s = shots[0]
    expect(s.worldHits.length).toBe(1)
    // The bullet stops at the surface, so the impact point IS the ray end.
    expect(s.worldHits[0].at).toEqual(s.ends[0])
    // Statue A's near face is the plane x = -2272 (rig geometry, #71): 128u from the eye at -2400.
    expect(s.worldHits[0].at[0]).toBeCloseTo(-2272, 0)
    const d = s.worldHits[0].dir
    expect(Math.hypot(d[0], d[1], d[2])).toBeCloseTo(1, 5)
    expect(d[0]).toBeGreaterThan(0.9) // fired down +x, small spread
  })

  it('a penetrated wall reports nothing: the M4A1 through statue A reports only the wall it STOPS at', () => {
    const { g, b } = mk()
    b.guns[2] = newGun('m4a1')
    b.move.pos = [-2400, -496, -64]
    for (let i = 0; i < 80; i++) g.step()
    const shots = fireOnce(g, b, { yaw: 0, pitch: 0 })
    expect(shots.length).toBe(1)
    const s = shots[0]
    expect(s.worldHits.length).toBe(1)
    // Past the statue's exit face (-2264): the statue itself, penetrated in ONE charge, gets no decal.
    expect(s.worldHits[0].at[0]).toBeGreaterThan(-2264)
    expect(s.worldHits[0].at).toEqual(s.ends[0])
  })

  it('a ray lost to the void behind a penetrated 16u boundary wall reports nothing', () => {
    const { g, b } = mk()
    b.guns[2] = newGun('m4a1')
    b.move.pos = [-2400, -496, -64]
    for (let i = 0; i < 80; i++) g.step()
    const shots = fireOnce(g, b, { yaw: 180, pitch: 0 }) // west boundary wall, void behind (row 1.52)
    expect(shots.length).toBe(1)
    const s = shots[0]
    expect(s.worldHits).toEqual([])
    const d = s.ends[0]
    expect(Math.hypot(d[0] - s.from[0], d[1] - s.from[1], d[2] - s.from[2])).toBeCloseTo(8192, 0)
  })

  it('an M3 (9 pellets) into statue A reports one worldHit per pellet ray', () => {
    const { g, b } = mk()
    b.guns[2] = newGun('m3')
    b.move.pos = [-2400, -496, -64]
    for (let i = 0; i < 80; i++) g.step()
    const shots = fireOnce(g, b, { yaw: 0, pitch: 0 })
    expect(shots.length).toBe(1)
    const s = shots[0]
    expect(s.ends.length).toBe(9)
    expect(s.worldHits.length).toBe(9)
    for (const h of s.worldHits) expect(h.at[0]).toBeCloseTo(-2272, 0)
  })

  it('a shot that hits a player reports NO worldHit for that ray', () => {
    const { g, a, b } = mk()
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1450, -500, -64]
    for (let i = 0; i < 80; i++) g.step()
    const shots = fireOnce(g, a, aimAt(g, 1, 2, 60, -1.5)) // re-aimed 12-06 onto the live head window (first-hit grid z60 x lateral -3..0); was z64
    expect(shots.length).toBe(1)
    expect(shots[0].worldHits).toEqual([])
  })
})
