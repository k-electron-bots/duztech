import { describe, expect, it } from 'vitest'
import { LANDING_PUNCH_SCALE, LANDING_PUNCH_VELOCITY } from '../src/constants'
import { Game, emptyInput } from '../src/game'
import { type FireInput, landingPunch, newGun, tickGun, tryFire } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'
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
  it('pins the constants: 0.013 per u/s, 250 u/s threshold', () => {
    expect([LANDING_PUNCH_SCALE, LANDING_PUNCH_VELOCITY]).toEqual([0.013, 250])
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

  it('exact boundary: 250 u/s gives no punch, just above does', () => {
    const g = newGun('usp')
    expect(landingPunch(g, 250)).toBe(false)
    expect(g.punchRoll).toBe(0)
    expect(landingPunch(g, 250.01)).toBe(true)
    expect(g.punchRoll).toBeCloseTo(250.01 * 0.013, 9)
  })

  it('drops under 250 u/s produce no punch; just over does (real landings)', () => {
    const low = dropRoll(30) // ~219 u/s
    expect(low.impact).toBeLessThan(LANDING_PUNCH_VELOCITY)
    expect(low.series.every((p) => p === 0)).toBe(true)
    const edge = dropRoll(45) // ~268 u/s
    expect(edge.impact).toBeGreaterThan(LANDING_PUNCH_VELOCITY)
    expect(edge.series[0]).toBeGreaterThan(0)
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
