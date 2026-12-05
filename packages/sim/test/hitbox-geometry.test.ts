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

// Row 1.94 / 1.32: per-hitgroup geometry. CALIBRATED 12-05 (docs/hitbox-calibration.md, judge-accepted
// derivation record): the dimensions are the measured idle1-frame0 per-group envelopes; these tests pin the
// calibrated SHAPE through the hit ray. The right-arm envelope is PROVISIONAL (record: idle1 evaluates it
// asymmetric, x reaching -34.88, pending a rig graze capture).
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
  it('the calibrated leg envelopes overlap the centreline and end below y +3.77 (idle1 frame 0)', () => {
    expect(shoot(body(), 0, 10)).toMatchObject({ kind: 'player', group: 'legs' }) // no centreline gap
    expect(shoot(body(), -5.5, 10)).toMatchObject({ kind: 'player', group: 'legs' })
    expect(shoot(body(), 5.5, 10).kind).toBe('none') // both leg envelopes end at y +3.28 / +3.77
  })

  it('arms are their own hitgroup at x1 and with no flinch; the provisional right-arm envelope reaches rearward', () => {
    // Calibrated 12-05: from the back at shoulder height the ray meets the right-arm envelope first
    // (rear reach -34.88, PROVISIONAL); from the front the chest face (x 5.92) is in front of the arms,
    // so the arms do not shadow the chest in idle1 frame 0.
    expect(shoot(body(), 0, 54)).toMatchObject({ kind: 'player', group: 'arms' })
    expect(traceShot(world, [600, 0, 54], [-1, 0, 0], [body()], 1)).toMatchObject({
      kind: 'player',
      group: 'chest',
    })
    expect(
      computeDamage(weapon('ak47'), 'arms', 0, { armor: 0, helmet: false }).health,
    ).toBeCloseTo(36, 5)
    const never = () => {
      throw new Error('no rng')
    }
    expect(victimFlinch('arms', 36, { armor: 0, helmet: false }, never)).toBeNull()
    expect(victimFlinch('arms', 36, { armor: 100, helmet: false }, never)).toBeNull()
  })

  it('the boxes turn with the facing: yaw 90, a side shot at chest height lands chest', () => {
    // Calibrated 12-05: the arm envelopes hang near the centreline, inside the chest silhouette from the
    // side (arm hits come from the rear reach or elevated angles), so a side shot meets the chest envelope.
    const b = body({ yaw: 90 })
    const fromWest = traceShot(world, [100, 0, 50], [1, 0, 0], [b], 1)
    expect(fromWest).toMatchObject({ kind: 'player', group: 'chest' })
    // From the front (facing +y, so the shooter stands at +y and fires -y) the chest is hit.
    const front = traceShot(world, [300, 100, 50], [0, -1, 0], [b], 1)
    expect(front.group).toBe('chest')
    // Distances survive the rotation: the front face is 5.92 deep (calibrated chest envelope).
    expect(front.dist).toBeCloseTo(100 - 5.92, 6)
  })

  it('head, chest and stomach keep their z bands; the calibrated legs sit left of the centreline', () => {
    expect(shoot(body(), 0, 64).group).toBe('head')
    expect(shoot(body(), 0, 50).group).toBe('chest')
    expect(shoot(body(), 0, 36).group).toBe('stomach')
    expect(shoot(body(), -8, 20).group).toBe('legs')
    expect(shoot(body(), 8, 20).kind).toBe('none') // both leg envelopes end below y +3.77
  })

  it('ducking scales the z bands only', () => {
    const d = body({ ducked: true })
    const local = hitboxesLocal(true)
    expect(Math.max(...local.map((h) => h.box[5]))).toBe(34.24) // head 68.48 x 36/72
    expect(shoot(d, 0, 32).group).toBe('head')
    expect(hitboxes(d).every((h) => h.box[5] <= 34.24)).toBe(true)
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
    expect(r.hits[0]?.exit).toBeCloseTo(94.08 + 42, 6) // entry at 100 - 5.92 (chest front face), plus the 42u jump
  })
})

describe('hit geometry through the game path (rotated victim)', () => {
  it('a victim facing the shooter is hit in the chest, and a side-on victim too (calibrated arms hang inside the chest silhouette)', () => {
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
    expect(groupFor(0)).toBe('chest') // facing +x: the shooter sees the left side; at chest height the arm envelopes (y within +3.58) sit inside the chest silhouette (y to +5.92)
  })
})
