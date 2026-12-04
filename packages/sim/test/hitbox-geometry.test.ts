import { describe, expect, it } from 'vitest'
import {
  type Body,
  computeDamage,
  hitboxes,
  hitboxesLocal,
  traceShot,
  traceShotMulti,
  victimFlinch,
} from '../src/damage'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'
import { World } from '../src/world'

// Row 1.94 / 1.32: per-hitgroup geometry. Every dimension is [U] (the real numbers live in the Valve
// model file, not bundled; see the comment on HITBOX_SET); these tests pin the SHAPE through the hit ray.
const world = new World([])
const body = (o: Partial<Body> = {}): Body => ({
  id: 2,
  pos: [300, 0, 0],
  ducked: false,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
  ...o,
})
const shoot = (b: Body, y: number, z: number, dir: [number, number, number] = [1, 0, 0]) =>
  traceShot(world, [0, y, z], dir, [b], 1)

describe('hit geometry (row 1.94)', () => {
  it('the legs are two boxes with a gap at the centreline: a low centre shot passes between them', () => {
    expect(shoot(body(), 0, 10).kind).toBe('none')
    expect(shoot(body(), 5.5, 10)).toMatchObject({ kind: 'player', group: 'legs' }) // the harness' ~5.5u offset
    expect(shoot(body(), -5.5, 10)).toMatchObject({ kind: 'player', group: 'legs' })
  })

  it('arms are their own hitgroup beside the chest, at x1 and with no flinch', () => {
    expect(shoot(body(), 12, 50)).toMatchObject({ kind: 'player', group: 'arms' })
    expect(shoot(body(), -12, 50)).toMatchObject({ kind: 'player', group: 'arms' })
    expect(shoot(body(), 0, 50).group).toBe('chest')
    expect(
      computeDamage(weapon('ak47'), 'arms', 0, { armor: 0, helmet: false }).health,
    ).toBeCloseTo(36, 5)
    const never = () => {
      throw new Error('no rng')
    }
    expect(victimFlinch('arms', 36, { armor: 0, helmet: false }, never)).toBeNull()
    expect(victimFlinch('arms', 36, { armor: 100, helmet: false }, never)).toBeNull()
  })

  it('the boxes turn with the facing: yaw 90 puts the left arm (local +y) on world -x', () => {
    const b = body({ yaw: 90 })
    // From the world -x side, local +y maps to world -x: the left arm is struck first.
    const fromWest = traceShot(world, [100, 0, 50], [1, 0, 0], [b], 1)
    expect(fromWest).toMatchObject({ kind: 'player', group: 'arms' })
    // From the front (facing +y, so the shooter stands at +y and fires -y) the chest is hit.
    const front = traceShot(world, [300, 100, 50], [0, -1, 0], [b], 1)
    expect(front.group).toBe('chest')
    // Distances survive the rotation: the front face is 14 deep (chest half depth).
    expect(front.dist).toBeCloseTo(100 - 14, 6)
  })

  it('head, stomach and the leg heights keep their verified ranges (z bands unchanged)', () => {
    expect(shoot(body(), 0, 64).group).toBe('head')
    expect(shoot(body(), 0, 50).group).toBe('chest')
    expect(shoot(body(), 0, 36).group).toBe('stomach')
    expect(shoot(body(), 8, 20).group).toBe('legs')
  })

  it('ducking scales the z bands only', () => {
    const d = body({ ducked: true })
    const local = hitboxesLocal(true)
    expect(Math.max(...local.map((h) => h.box[5]))).toBe(36)
    expect(shoot(d, 0, 32).group).toBe('head')
    expect(hitboxes(d).every((h) => h.box[5] <= 36)).toBe(true)
  })

  it('a side-on ray at z=48 hits one body exactly once (arm, torso, far arm are one victim: 42u jump > body width)', () => {
    const pen = { count: 3, distance: 400, power: 35 }
    for (const yaw of [0, 33, 90, 200]) {
      const r = traceShotMulti(world, [300, -100, 48], [0, 1, 0], [body({ yaw })], 1, 8192, pen)
      expect(r.hits).toHaveLength(1)
    }
    // legs > legs: a ray along the leg row hits one leg only.
    const legs = traceShotMulti(world, [300, -100, 10], [0, 1, 0], [body()], 1, 8192, pen)
    expect(legs.hits.map((h) => h.group)).toEqual(['legs'])
  })

  it('a pass-through resumes 42u past the entry point, in any facing (FireBullets3 vecSrc)', () => {
    const b = body({ yaw: 90 })
    const r = traceShotMulti(world, [300, 100, 50], [0, -1, 0], [b], 1, 8192, {
      count: 3,
      distance: 100,
      power: 35,
    })
    expect(r.hits[0]?.group).toBe('chest')
    expect(r.hits[0]?.exit).toBeCloseTo(86 + 42, 6) // entry at 100 - 14, plus the 42u jump
  })
})

describe('hit geometry through the game path (rotated victim)', () => {
  it('a victim facing the shooter is hit in the chest, the same victim turned side-on in the arm', () => {
    const groupFor = (victimYaw: number) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const a = g.addPlayer(1, 'a', 'T') // victim
      const b = g.addPlayer(2, 'b', 'CT') // shooter
      for (let i = 0; i < 80; i++) g.step() // past the deploy gate
      a.move.pos = [-1500, -500, -64]
      a.move.vel = [0, 0, 0]
      a.move.yaw = victimYaw
      a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: victimYaw } }
      a.health = 1000
      b.move.pos = [-1500, -500 + 60, -64] // 60u on the victim's +y side
      b.move.vel = [0, 0, 0]
      const e = g.eyePos(b)
      const dz = a.move.pos[2] + 50 - e[2]
      b.input = {
        ...b.input,
        fire: true,
        cmd: { ...b.input.cmd, yaw: -90, pitch: (-Math.atan2(dz, 60) * 180) / Math.PI },
      }
      for (const ev of g.step()) if (ev.t === 'hit') return ev.group
      return undefined
    }
    expect(groupFor(90)).toBe('chest') // facing +y, toward the shooter
    expect(groupFor(0)).toBe('arms') // facing +x: the shooter sees the left side
  })
})
