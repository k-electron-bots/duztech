import { describe, expect, it } from 'vitest'
import { LANDING_PUNCH_SCALE, LANDING_PUNCH_VELOCITY } from '../src/constants'
import { Game } from '../src/game'
import { landingPunch, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'

const FLOOR = -64
const DECAY_LEN = (len: number) => Math.max(0, len - (10 + len * 0.5) * 0.01)

/** One player dropped from `height` above the pit floor; returns the punch pitch on every tick from landing on. */
function dropPunch(height: number) {
  const g = new Game(loadArena(), 3)
  g.awaitingStart = false
  const a = g.addPlayer(1, 't1', 'T')
  g.addPlayer(2, 'c1', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  a.move = newPlayerMove([-2300, -416, FLOOR + height])
  const gun = a.guns[a.slot]
  if (!gun) throw new Error('no gun')
  const series: number[] = []
  let landedAt = -1
  let impact = 0
  for (let i = 0; i < 300; i++) {
    g.step()
    if (a.move.landed > 0 && landedAt < 0) {
      landedAt = i
      impact = a.move.landed
    }
    if (landedAt >= 0) series.push(gun.punchPitch)
  }
  return { series, impact, landedAt }
}

describe('landing view punch', () => {
  it('pins the constants: 0.013 per u/s, 250 u/s threshold', () => {
    expect([LANDING_PUNCH_SCALE, LANDING_PUNCH_VELOCITY]).toEqual([0.013, 250])
  })

  it('worked example from the rig capture: 824 u/s -> 10.712 degrees down', () => {
    const g = newGun('usp')
    expect(landingPunch(g, 824)).toBe(true)
    expect(g.punchPitch).toBeCloseTo(-10.712, 6)
  })

  it('a 464u drop punches impact velocity x 0.013 on the landing tick, then decays', () => {
    const { series, impact } = dropPunch(464)
    expect(series[0]).toBeCloseTo(-impact * 0.013, 6)
    expect(impact).toBeGreaterThan(780)
    expect(impact).toBeLessThan(860)
    // spring decay: len -= (10 + len*0.5) * dt each tick, from the verified recoil recovery rule
    expect(series[1]).toBeCloseTo(-DECAY_LEN(impact * 0.013), 6)
    expect(Math.abs(series[10] as number)).toBeLessThan(Math.abs(series[1] as number))
    expect(series[series.length - 1]).toBeCloseTo(0, 6)
  })

  it('drops under 250 u/s fall velocity produce no punch; just over does', () => {
    const low = dropPunch(30) // sqrt(2*800*30) ~ 219 u/s
    expect(low.impact).toBeGreaterThan(0)
    expect(low.impact).toBeLessThan(LANDING_PUNCH_VELOCITY)
    expect(low.series.every((p) => p === 0)).toBe(true)
    const edge = dropPunch(45) // ~268 u/s
    expect(edge.impact).toBeGreaterThan(LANDING_PUNCH_VELOCITY)
    expect(edge.series[0]).toBeLessThan(0)
  })

  it('punch fires below the damage threshold (250-500 u/s) with no health loss', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move = newPlayerMove([-2300, -416, FLOOR + 100])
    let minPunch = 0
    for (let i = 0; i < 80; i++) {
      g.step()
      minPunch = Math.min(minPunch, a.guns[a.slot]?.punchPitch ?? 0)
    }
    expect(a.health).toBe(100)
    expect(minPunch).toBeCloseTo(-392 * 0.013, 0) // ~ -5.1 degrees at a 392 u/s landing
  })

  it('a hold tick after the landing tick does not re-kick the view', () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move = newPlayerMove([-2300, -416, FLOOR + 464])
    const gun = a.guns[a.slot]
    if (!gun) throw new Error('no gun')
    for (let i = 0; i < 300 && !(a.move.landed > 0); i++) g.step()
    const first = gun.punchPitch
    expect(first).toBeLessThan(-5)
    a.input.hold = true
    g.step()
    expect(Math.abs(gun.punchPitch)).toBeLessThan(Math.abs(first))
    for (let i = 0; i < 100; i++) g.step()
    expect(gun.punchPitch).toBeCloseTo(0, 6)
  })
})
