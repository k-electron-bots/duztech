import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Hull } from '../src/bsp'
import { checkWater, newPlayerMove } from '../src/movement'

/**
 * Row 1.325, domain-keying rule (judge ruling 2026-12-08): consumers key on the settled flag the source uses (usehull / FL_DUCKING = m.ducked), never on the key-press
 * transition (m.ducking). Each case sets the two flags apart and asserts which one the consumer reads. [R] pm_shared.cpp:1563-1583 (PM_CheckWater indexes
 * player_mins/maxs[usehull]), util.h:86-87 (ducked entity box 72 / 50 tall).
 */
const map = loadArena()

describe('water level samples follow usehull (FL_DUCKING), not the key press', () => {
  // arena trench at x -1830, y -988: feet z -110 reads level 2 with the standing sample points and 3 with the ducked ones
  // checkWater is called directly: stepPlayer finishes a duck at once off the ground, so a transition state cannot be held through a step in the water.
  const level = (ducking: boolean, ducked: boolean, duckTime = 0): number => {
    const m = newPlayerMove([-1830, -988, -110], 0)
    m.ducking = ducking
    m.ducked = ducked
    m.duckTime = duckTime
    checkWater({ bsp: map.bsp, others: [], m, dt: 0.01, hull: map.bsp.hulls[1] as Hull })
    return m.waterLevel
  }
  it('transition (ducking, not yet ducked): standing sample points, level 2', () => {
    expect(level(true, false)).toBe(2)
  })
  it('settled (ducked): ducked sample points, level 3', () => {
    expect(level(true, true)).toBe(3)
  })
  // The eye sample is origin + view_ofs[2], the ramping offset (pm_shared.cpp:1592-1593 [R]): at the end of the ramp (duckTime 600) the eye is at 30 while usehull is still standing.
  it('transition with the view ramp finished: standing hull midpoint, ramped eye, level 3', () => {
    expect(level(true, false, 600)).toBe(3)
  })
  it('transition at the press (ramp not started): eye still 53, level 2', () => {
    expect(level(true, false, 1000)).toBe(2)
  })
})

describe('armoury pickup touch height follows FL_DUCKING: 72 standing, 50 ducked (ENTITY absbox)', () => {
  const touched = (ducking: boolean, ducked: boolean, below: number): boolean => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.move.pos = [pk.pos[0], pk.pos[1], pk.pos[2] - below]
    a.move.ducking = ducking
    a.move.ducked = ducked
    ;(g as unknown as { touchPickups(p: unknown, ev: unknown[]): void }).touchPickups(a, [])
    return a.guns[1]?.weaponId === 'm4a1'
  }
  it('ducked, item bottom 48 above the feet: touched (50 + 1 reaches it; the old 36 did not)', () => {
    expect(touched(true, true, 48)).toBe(true)
  })
  it('ducked, item bottom 52 above the feet: not touched', () => {
    expect(touched(true, true, 52)).toBe(false)
  })
  it('transition (ducking, not yet ducked), item bottom 60 above the feet: touched with the standing 72', () => {
    expect(touched(true, false, 60)).toBe(true)
  })
  it('standing, item bottom 74 above the feet: not touched', () => {
    expect(touched(false, false, 74)).toBe(false)
  })
})

describe('weapon box touch and drop origin follow FL_DUCKING (ENTITY domain, judge ruling 2026-12-08)', () => {
  // [R] weapons.cpp:2012 (Touch), :2471-2475 (absbox origin + (-16,-16,0)/(16,16,16)); util.h:86-87. No BSP hull is read by either path.
  const taken = (ducking: boolean, ducked: boolean, above: number): boolean => {
    const g = new Game(map, 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.guns[1] = undefined as never
    delete a.guns[1]
    a.move.pos = [-1500, -500, -64]
    a.move.ducking = ducking
    a.move.ducked = ducked
    g.boxes.push({
      id: 7,
      weapon: 'awp',
      ammo: 5,
      reserve: 0,
      silenced: false,
      pos: [-1500, -500, -64 + above],
      vel: [0, 0, 0],
      resting: true,
      bornTick: g.tick,
    } as never)
    ;(g as unknown as { touchBoxes: (p: unknown, ev: unknown[]) => void }).touchBoxes(a, [])
    return g.boxes.length === 0
  }
  it('box 60 above the feet: touched standing (top 73), missed ducked (top 51)', () => {
    expect(taken(false, false, 60)).toBe(true)
    expect(taken(false, true, 60)).toBe(false)
  })
  it('keys on the settled flag: transition alone stays standing, settled alone is ducked', () => {
    expect(taken(true, false, 60)).toBe(true)
    expect(taken(false, true, 60)).toBe(false)
  })
  it('drop origin height: 36 standing, 18 ducked above the feet, from the settled flag only', () => {
    const z = (ducking: boolean, ducked: boolean): number => {
      const g = new Game(map, 3)
      g.awaitingStart = false
      const a = g.addPlayer(1, 'a', 'T')
      g.addPlayer(2, 'b', 'CT')
      g.step()
      a.move.ducking = ducking
      a.move.ducked = ducked
      const before = a.move.pos[2]
      ;(g as unknown as { dropWeapon: (p: unknown) => void }).dropWeapon(a)
      return (g.boxes[0]?.pos[2] ?? Number.NaN) - before
    }
    expect(z(true, false)).toBe(36)
    expect(z(false, true)).toBe(18)
  })
})
