import { ACCELERATE, FRICTION, STOP_SPEED } from '@duztech/sim'
import { describe, expect, it } from 'vitest'
import { type ObsPlayer, Observer, type Vec3 } from '../src/observer'

// Row 1.15, source-derived. ReGameDLL_CS regamedll/pm_shared/pm_shared.cpp:1829-1983 PM_SpectatorMove (stock build,
// no REGAMEDLL_ADD / REGAMEDLL_FIXES): OBS_ROAMING branch = friction x1.5 on max(speed, stopspeed), accelerate
// with the command wish clamped to spectatormaxspeed, early return when addspeed <= 0 (origin not advanced),
// else origin += frametime x velocity; every other mode copies the target origin and zeroes velocity.
// The reference below is written from that source, independent of observer.ts. Constants that are NOT in the
// source files (engine movevars) stay [U]: spectatormaxspeed 500 and the 400 command speed are recalled.
const SPEC_MAX = 500 // [U] recalled engine default
const CMD = 400 // [U] recalled cl_forwardspeed / cl_sidespeed

interface Cmd {
  forward: number
  side: number
  yaw: number
  pitch: number
}
function refStep(vel: Vec3, pos: Vec3, c: Cmd, dt: number): { vel: Vec3; pos: Vec3 } {
  let v: Vec3 = [...vel]
  const speed = Math.hypot(v[0], v[1], v[2])
  if (speed >= 1.0) {
    const friction = FRICTION * 1.5
    const control = Math.max(speed, STOP_SPEED)
    let newspeed = speed - friction * (control * dt)
    if (newspeed < 0) newspeed = 0
    newspeed /= speed
    v = [v[0] * newspeed, v[1] * newspeed, v[2] * newspeed]
  } else v = [0, 0, 0]
  const y = (c.yaw * Math.PI) / 180
  const p = (c.pitch * Math.PI) / 180
  // AngleVectors: forward = (cp cy, cp sy, -sp), right = (sy, -cy, 0) (roll 0)
  const f: Vec3 = [Math.cos(p) * Math.cos(y), Math.cos(p) * Math.sin(y), -Math.sin(p)]
  const r: Vec3 = [Math.sin(y), -Math.cos(y), 0]
  const fm = c.forward * CMD
  const sm = c.side * CMD
  const wishvel: Vec3 = [f[0] * fm + r[0] * sm, f[1] * fm + r[1] * sm, f[2] * fm + r[2] * sm]
  let wishspeed = Math.hypot(...wishvel)
  const wishdir: Vec3 =
    wishspeed > 0
      ? [wishvel[0] / wishspeed, wishvel[1] / wishspeed, wishvel[2] / wishspeed]
      : [0, 0, 0]
  if (wishspeed > SPEC_MAX) wishspeed = SPEC_MAX
  const currentspeed = v[0] * wishdir[0] + v[1] * wishdir[1] + v[2] * wishdir[2]
  const addspeed = wishspeed - currentspeed
  if (addspeed <= 0) return { vel: v, pos: [...pos] } // stock: return before the move
  let accelspeed = ACCELERATE * dt * wishspeed
  if (accelspeed > addspeed) accelspeed = addspeed
  v = [
    v[0] + accelspeed * wishdir[0],
    v[1] + accelspeed * wishdir[1],
    v[2] + accelspeed * wishdir[2],
  ]
  return { vel: v, pos: [pos[0] + dt * v[0], pos[1] + dt * v[1], pos[2] + dt * v[2]] }
}

const none = { jump: false, attack: false, attack2: false, forward: 0, side: 0, yaw: 0, pitch: 0 }
const MY = 1
const dead = (id: number): ObsPlayer => ({ id, alive: false, team: 'CT', pos: [0, 0, 0] })
const alive = (id: number, pos: Vec3): ObsPlayer => ({ id, alive: true, team: 'T', pos })

describe('PM_SpectatorMove roaming (row 1.15, source)', () => {
  // A scripted flight: every combination of forward/side in {-1,0,1}, varied yaw and pitch, accel, coast,
  // reverse, saturation (diagonal wish length 565 > 500), friction below the stopspeed.
  const script: Cmd[] = []
  const keys = [-1, 0, 1]
  let n = 0
  for (const forward of keys)
    for (const side of keys)
      for (let k = 0; k < 40; k++) {
        script.push({ forward, side, yaw: (n * 37) % 360, pitch: ((n * 13) % 170) - 85 })
        n++
      }
  // 0.2 and 0.5 are far past a real frame: accelspeed > addspeed (the accel cap) and newspeed < 0 (friction floor) both bite.
  for (const dt of [0.01, 1 / 60, 0.0083, 0.2, 0.5]) {
    it(`matches the source recomputation step by step at frametime ${dt}`, () => {
      const o = new Observer()
      o.start(0, [10, -20, 30])
      let ref = { vel: [0, 0, 0] as Vec3, pos: [10, -20, 30] as Vec3 }
      script.forEach((c, i) => {
        o.think(5 + i * dt, dt, { ...none, ...c }, [dead(MY)], MY)
        ref = refStep(ref.vel, ref.pos, c, dt)
        for (let a = 0; a < 3; a++) {
          expect(o.vel[a], `step ${i} vel[${a}]`).toBeCloseTo(ref.vel[a] as number, 9)
          expect(o.pos[a], `step ${i} pos[${a}]`).toBeCloseTo(ref.pos[a] as number, 9)
        }
      })
    })
  }

  it('terminal speed: friction 6 x speed balances accelerate 5 x wishspeed; the diagonal is clamped to 500 first', () => {
    // accelspeed = accelerate x dt x wishspeed; friction removes 1.5 x 4 x speed x dt. Fixed point = 5 x wish / 6.
    // Forward alone: wish 400 (command speed [U]) -> 333.33. Full diagonal: wish 565.7 clamps to 500 -> 416.67.
    const cases: [{ forward: number; side: number }, number][] = [
      [{ forward: 1, side: 0 }, (ACCELERATE * CMD) / (FRICTION * 1.5)],
      [{ forward: 1, side: 1 }, (ACCELERATE * SPEC_MAX) / (FRICTION * 1.5)],
    ]
    for (const [c, want] of cases) {
      const o = new Observer()
      o.start(0, [0, 0, 0])
      for (let i = 0; i < 600; i++) o.think(5 + i * 0.01, 0.01, { ...none, ...c }, [dead(MY)], MY)
      expect(Math.hypot(...o.vel)).toBeCloseTo(want, 1)
    }
  })

  it('speeds under 1 u/s are zeroed (the speed >= 1.0 gate)', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    o.vel = [0.9, 0, 0]
    o.think(5, 0.01, none, [dead(MY)], MY)
    expect(o.vel).toEqual([0, 0, 0])
  })

  it('a tracking mode zeroes the velocity and copies the target origin (every non-roaming mode)', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    for (let i = 0; i < 100; i++)
      o.think(5 + i * 0.01, 0.01, { ...none, forward: 1 }, [dead(MY), alive(2, [300, 0, 0])], MY)
    expect(Math.hypot(...o.vel)).toBeGreaterThan(100)
    // jump press (edge): roam -> chase on the living player 2
    o.think(7, 0.01, none, [dead(MY), alive(2, [300, 0, 0])], MY)
    o.think(7.01, 0.01, { ...none, jump: true }, [dead(MY), alive(2, [300, 0, 0])], MY)
    expect(o.mode).toBe('chase')
    o.think(7.02, 0.01, none, [dead(MY), alive(2, [310, 5, 7])], MY)
    expect(o.pos).toEqual([310, 5, 7])
    expect(o.vel).toEqual([0, 0, 0])
  })

  it('in-eye mode also zeroes the velocity and copies the target origin', () => {
    const o = new Observer()
    o.start(0, [0, 0, 0])
    const ps = (pos: Vec3) => [dead(MY), alive(2, pos)]
    for (let i = 0; i < 100; i++)
      o.think(5 + i * 0.01, 0.01, { ...none, forward: 1 }, ps([300, 0, 0]), MY)
    expect(Math.hypot(...o.vel)).toBeGreaterThan(100)
    // two jump presses past the 0.2 s cooldown: roam -> chase -> in-eye
    for (const t of [7, 7.5]) {
      o.think(t - 0.01, 0.01, none, ps([300, 0, 0]), MY)
      o.think(t, 0.01, { ...none, jump: true }, ps([300, 0, 0]), MY)
    }
    expect(o.mode).toBe('ineye')
    o.think(8, 0.01, none, ps([320, 9, 11]), MY)
    expect(o.pos).toEqual([320, 9, 11])
    expect(o.vel).toEqual([0, 0, 0])
  })
})
