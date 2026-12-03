import { describe, expect, it } from 'vitest'
import { LANDING_PUNCH_MIN_VELOCITY, LANDING_PUNCH_SCALE } from '../src/constants'
import { fallDamage } from '../src/damage'
import { Game, emptyInput } from '../src/game'
import { type FireInput, landingPunch, newGun, tickGun, tryFire } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'
import { Rng } from '../src/rng'

const FLOOR = -64
const DECAY_LEN = (len: number) => Math.max(0, len - (10 + len * 0.5) * 0.01)

function setup(height: number) {
  const g = new Game(loadArena(), 3)
  g.awaitingStart = false
  const a = g.addPlayer(1, 't1', 'T')
  g.addPlayer(2, 'c1', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  a.move = newPlayerMove([-2300, -416, FLOOR + height])
  const gun = a.guns[a.slot]
  if (!gun) throw new Error('no gun')
  return { g, a, gun }
}

/** Roll punch on every tick from the landing tick on. */
function dropRoll(height: number) {
  const { g, a, gun } = setup(height)
  const series: number[] = []
  let landed = false
  let impact = 0
  for (let i = 0; i < 300; i++) {
    g.step()
    if (a.move.landed > 0 && !landed) {
      landed = true
      impact = a.move.landed
    }
    if (landed) series.push(gun.punchRoll)
  }
  return { series, impact }
}

describe('landing view punch (roll, judge ruling on #23)', () => {
  it('pins the constants: 0.013 per u/s, punch fires at fv >= 296 (issue #33)', () => {
    expect([LANDING_PUNCH_SCALE, LANDING_PUNCH_MIN_VELOCITY]).toEqual([0.013, 296])
  })

  it('worked example from the rig capture: 824 u/s -> 10.712 degrees of roll', () => {
    const g = newGun('usp')
    expect(landingPunch(g, 824)).toBe(true)
    expect(g.punchRoll).toBeCloseTo(10.712, 6)
  })

  it('a 464u drop rolls impact velocity x 0.013 on the landing tick, then decays', () => {
    const { series, impact } = dropRoll(464)
    expect(series[0]).toBeCloseTo(impact * 0.013, 6)
    expect(impact).toBeGreaterThan(780)
    expect(impact).toBeLessThan(860)
    expect(series[1]).toBeCloseTo(DECAY_LEN(impact * 0.013), 6)
    expect(Math.abs(series[10] as number)).toBeLessThan(Math.abs(series[1] as number))
    expect(series[series.length - 1]).toBeCloseTo(0, 6)
  })

  it('exact boundary (issue #33): fires AT 296, not at 288 or just under 296', () => {
    const g = newGun('usp')
    expect(landingPunch(g, 295.99)).toBe(false)
    expect(g.punchRoll).toBe(0)
    expect(landingPunch(g, 296)).toBe(true)
    expect(g.punchRoll).toBeCloseTo(296 * 0.013, 9)
    const h = newGun('usp')
    expect(landingPunch(h, 288)).toBe(false)
    expect(h.punchRoll).toBe(0)
  })

  it('rig sweep (issue #33): no punch at 208/252/260/276/280/288, roll = fv x 0.013 at 296..1056', () => {
    for (const fv of [208, 252, 260, 276, 280, 288]) {
      const g = newGun('usp')
      expect(landingPunch(g, fv)).toBe(false)
      expect(g.punchRoll).toBe(0)
    }
    const rig: [number, number][] = [
      [296, 3.848],
      [304, 3.952],
      [360, 4.68],
      [400, 5.2],
      [432, 5.616],
      [488, 6.344],
      [504, 6.552],
      [824, 10.712],
      [1056, 13.728],
    ]
    for (const [fv, roll] of rig) {
      const g = newGun('usp')
      expect(landingPunch(g, fv)).toBe(true)
      expect(g.punchRoll).toBeCloseTo(roll, 9)
    }
  })

  it('punch and fall damage gates are independent: fv 296-500 punches with no damage, 504 punches and hurts', () => {
    for (const fv of [296, 400, 500]) {
      expect(landingPunch(newGun('usp'), fv)).toBe(true)
      expect(fallDamage(fv)).toBe(0)
    }
    expect(landingPunch(newGun('usp'), 504)).toBe(true)
    expect(fallDamage(504)).toBeGreaterThan(0)
  })

  it('real landings: every drop under fv 296 is silent, every drop from 296 up punches (sweep 25-80u)', () => {
    let silent = 0
    let punched = 0
    for (let h = 25; h <= 80; h += 1) {
      const r = dropRoll(h)
      if (r.impact < LANDING_PUNCH_MIN_VELOCITY) {
        silent++
        expect(r.series.every((p) => p === 0)).toBe(true)
      } else {
        punched++
        expect(r.series[0]).toBeCloseTo(r.impact * 0.013, 6)
      }
    }
    expect(silent).toBeGreaterThan(5)
    expect(punched).toBeGreaterThan(5)
  })

  it('ordinary jumps on flat floor (issue #33 review): standing jump lands at 259.67 and is silent, duck-jump lands at 307.67 and rolls', () => {
    const bsp = loadArena().bsp
    const idle = { forward: 0, side: 0, jump: false, duck: false, walk: false, yaw: 180, pitch: 0 }
    const jumpLanding = (duck: boolean) => {
      const m = newPlayerMove([-2300, -416, FLOOR])
      for (let i = 0; i < 40; i++) stepPlayer(bsp, m, idle, 250)
      for (let i = 0; i < 400; i++) {
        stepPlayer(bsp, m, { ...idle, jump: i < 3, duck }, 250)
        if (m.landed > 0) return m.landed
      }
      throw new Error('no landing')
    }
    const stand = jumpLanding(false)
    expect(stand).toBeCloseTo(259.67, 1)
    expect(landingPunch(newGun('usp'), stand)).toBe(false)
    const duck = jumpLanding(true)
    expect(duck).toBeCloseTo(307.67, 1)
    const g = newGun('usp')
    expect(landingPunch(g, duck)).toBe(true)
    expect(g.punchRoll).toBeCloseTo(307.67 * 0.013, 2)
  })

  it('the old 250 gate is gone: a ~268 u/s real landing no longer punches', () => {
    const r = dropRoll(45)
    expect(r.impact).toBeGreaterThan(250)
    expect(r.impact).toBeLessThan(288)
    expect(r.series.every((p) => p === 0)).toBe(true)
  })

  it('assigns roll: pitch and yaw recoil punch are untouched, a second landing replaces rather than adds', () => {
    const g = newGun('usp')
    g.punchPitch = 3
    g.punchYaw = -1.5
    landingPunch(g, 600)
    expect([g.punchPitch, g.punchYaw]).toEqual([3, -1.5])
    expect(g.punchRoll).toBeCloseTo(7.8, 9)
    landingPunch(g, 400)
    expect(g.punchRoll).toBeCloseTo(5.2, 9)
  })

  it('roll shares the decay with recoil (decay acts on the full punch vector length)', () => {
    const g = newGun('usp')
    g.punchPitch = 3
    g.punchRoll = 4 // length 5
    tickGun(g, 1)
    const k = DECAY_LEN(5) / 5
    expect(g.punchPitch).toBeCloseTo(3 * k, 9)
    expect(g.punchRoll).toBeCloseTo(4 * k, 9)
  })

  it('roll never changes the fire direction', () => {
    const base = (): FireInput => ({
      tick: 10,
      seed: 5,
      speed2d: 0,
      onGround: true,
      ducked: false,
      yaw: 30,
      pitch: -5,
      trigger: true,
      triggerEdge: true,
      rng: new Rng(1),
    })
    const a = newGun('usp')
    const b = newGun('usp')
    b.punchRoll = 10
    expect(tryFire(b, base())).toEqual(tryFire(a, base()))
  })

  it('a hold tick after the landing tick does not re-kick the view', () => {
    const { g, a, gun } = setup(464)
    for (let i = 0; i < 300 && !(a.move.landed > 0); i++) g.step()
    const first = gun.punchRoll
    expect(first).toBeGreaterThan(5)
    a.input.hold = true
    g.step()
    expect(gun.punchRoll).toBeLessThan(first)
    for (let i = 0; i < 100; i++) g.step()
    expect(gun.punchRoll).toBeCloseTo(0, 6)
  })

  it('the roll survives a weapon switch (it is the player view, not the gun)', () => {
    const { g, a, gun } = setup(464)
    for (let i = 0; i < 300 && !(a.move.landed > 0); i++) g.step()
    const roll = gun.punchRoll
    a.input = { ...emptyInput(), slot: 3 }
    g.step()
    const knife = a.guns[3]
    expect(a.slot).toBe(3)
    expect(knife?.punchRoll).toBeGreaterThan(0)
    expect(knife?.punchRoll).toBeLessThanOrEqual(roll)
    expect(gun.punchRoll).toBe(0)
  })

  it('a landing in the damage range (392 u/s) rolls and costs no health', () => {
    const { g, a, gun } = setup(100)
    let maxRoll = 0
    for (let i = 0; i < 80; i++) {
      g.step()
      maxRoll = Math.max(maxRoll, gun.punchRoll)
    }
    expect(a.health).toBe(100)
    expect(maxRoll).toBeCloseTo(392 * 0.013, 0)
  })
})
