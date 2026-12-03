import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// Issue #77, row 1.12 (rig-VERIFIED 20261203, drown1/2/3 + drown-surfacing-20261203.csv):
// 12.0 s of air from submersion (waterlevel 3), then one damage tick every 1 s, ramp 3/4/5 steady,
// overkill allowed (no clamp at 0), no flinch/punch, armor bypassed. Surfacing stops the ticks;
// a full fresh window and ramp after surfacing (rig measured 18 s out; refill rate between
// instant and 18 s unmeasured - the port refills instantly, source-consistent, noted in the row).
const map = loadArena()
const WET: Vec3 = [-1800, -600, -250] // water channel (rig: x[-1920,-1664], surface -64, floor -256)

const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  return { g, a, b }
}

/** Pins the player underwater (or back on dry land) and steps once, returning the tick's events. */
const stepAt = (g: Game, p: Player, pos: Vec3): GameEvent[] => {
  p.move.pos = [...pos]
  p.move.vel = [0, 0, 0]
  return g.step()
}
const drownEv = (ev: GameEvent[]) => ev.filter((e) => e.t === 'drown')

describe('drowning (#77, row 1.12)', () => {
  it('12.0 s of air, then 3/4/5/5 steady every 1 s; armor and punch untouched', () => {
    const { g, b } = mk()
    stepAt(g, b, WET)
    expect(b.move.waterLevel).toBe(3)
    const dmgs: number[] = []
    for (let i = 0; i < 1199; i++) dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([]) // still holding its breath at 11.99 s
    expect(b.health).toBe(100)
    for (const want of [3, 4, 5, 5]) {
      for (let i = 0; i < 100; i++) dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
      expect(dmgs[dmgs.length - 1]).toBe(want)
    }
    expect(dmgs).toEqual([3, 4, 5, 5])
    expect(b.health).toBe(100 - 3 - 4 - 5 - 5)
    expect(b.armor).toBe(100) // DMG_DROWN bypasses the kevlar branch [R]
    const gun = b.guns[2]
    expect([gun?.punchPitch, gun?.punchRoll]).toEqual([0, 0]) // no flinch/punch on drowning ticks
  })

  it('a lethal tick overkills without clamping (rig: hp to -2), kills like a world death, no hit event', () => {
    const { g, b } = mk()
    b.health = 6
    stepAt(g, b, WET)
    let kills: Extract<GameEvent, { t: 'kill' }>[] = []
    let sawHit = false
    for (let i = 0; i < 1400 && b.alive; i++) {
      for (const e of stepAt(g, b, WET)) {
        if (e.t === 'kill') kills.push(e)
        if (e.t === 'hit' && e.target === b.id) sawHit = true
      }
    }
    expect(b.alive).toBe(false)
    expect(b.health).toBeLessThan(0) // 6 - 3 - 4 = -1: overkill, no clamp at 0
    expect(sawHit).toBe(false) // drowning never goes through the gun-hit path
    expect(kills).toEqual([{ t: 'kill', killer: 2, victim: 2, weapon: 'drown', headshot: false }])
    expect(b.kills).toBe(-1) // world death is a suicide: frags -1 [R]
    expect(b.deaths).toBe(1)
  })

  it('waist-deep water (waterlevel 2, eyes above the surface) never drowns', () => {
    const { g, b } = mk()
    const shallow: Vec3 = [-1800, -600, -100] // feet/waist wet, eyes at -47 above the -64 surface
    stepAt(g, b, shallow)
    expect(b.move.waterLevel).toBe(2)
    for (let i = 0; i < 2000; i++)
      for (const e of stepAt(g, b, shallow)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(100)
  })
  it('surfacing stops the ticks instantly and resets the air window and the ramp', () => {
    const { g, a, b } = mk()
    const dry = [...a.move.pos] as Vec3
    stepAt(g, b, WET)
    for (let i = 0; i < 1300; i++) stepAt(g, b, WET) // two ticks taken: 3 + 4
    expect(b.health).toBe(93)
    // Surface: ticks stop immediately.
    for (let i = 0; i < 2000; i++) for (const e of stepAt(g, b, dry)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(93)
    // Re-submersion: a FULL fresh 12.0 s window, then the ramp restarts at 3.
    stepAt(g, b, WET)
    for (let i = 0; i < 1199; i++) for (const e of stepAt(g, b, WET)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(93)
    const dmgs: number[] = []
    for (let i = 0; i < 100; i++) dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([3])
    expect(b.health).toBe(90)
  })
})
