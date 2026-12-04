import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// Issue #77, row 1.12 (rig-VERIFIED 20261203, drown1/2/3 + drown-surfacing-20261203.csv):
// first damage tick 1168 frames (11.68 s at the rig's exact 10 ms frame, row 1.71) after
// submersion (waterlevel 3), then ticks every 97/98 frames alternating, ramp 3/4/5 steady,
// no flinch/punch, armor bypassed. Dead health clamps at 0 like fall and bullet deaths (the
// rig's -2 is a reference-side, HUD-hidden reading). Surfacing stops the ticks; a full fresh
// window and ramp after surfacing (rig measured 18 s out; refill rate between instant and 18 s
// unmeasured - the port refills instantly, source-consistent, noted in the row).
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
  it('air window 1168 frames, then 3/4/5/5 steady at 97/98-frame alternating cadence; armor and punch untouched', () => {
    const { g, b } = mk()
    stepAt(g, b, WET)
    expect(b.move.waterLevel).toBe(3)
    const dmgs: number[] = []
    for (let i = 0; i < 1167; i++) dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([]) // still holding its breath at frame 1167
    expect(b.health).toBe(100)
    // +1 lands the first tick at frame 1168 exactly; each later gap pins the cadence and its
    // order: silence for gap-1 frames, then the tick on the last frame.
    for (const [gap, want] of [
      [1, 3],
      [97, 4],
      [98, 5],
      [97, 5],
    ] as const) {
      for (let i = 0; i < gap - 1; i++)
        for (const e of stepAt(g, b, WET)) expect(e.t).not.toBe('drown')
      const ev = drownEv(stepAt(g, b, WET)).map((e) => e.dmg)
      expect(ev).toEqual([want])
      dmgs.push(...ev)
    }
    expect(dmgs).toEqual([3, 4, 5, 5])
    expect(b.health).toBe(100 - 3 - 4 - 5 - 5)
    expect(b.armor).toBe(100) // DMG_DROWN bypasses the kevlar branch [R]
    const gun = b.guns[2]
    expect([gun?.punchPitch, gun?.punchRoll]).toEqual([0, 0]) // no flinch/punch on drowning ticks
  })

  it('a lethal tick clamps dead health at 0 (the rig reads -2 reference-side), kills like a world death, no hit event', () => {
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
    expect(b.health).toBe(0) // dead health clamps at 0, like fall and bullet deaths
    expect(sawHit).toBe(false) // drowning never goes through the gun-hit path
    expect(kills).toEqual([{ t: 'kill', killer: 2, victim: 2, weapon: 'drown', headshot: false }])
    expect(b.kills).toBe(0) // world death: victim frags unchanged (stock PlayerKilled world branch) [R]
    expect(b.deaths).toBe(1)
  })

  it('a hold tick (stale water level) never fires or starts a drown tick', () => {
    const { g, b } = mk()
    stepAt(g, b, WET)
    for (let i = 0; i < 1167; i++) stepAt(g, b, WET)
    b.input.hold = true
    expect(drownEv(stepAt(g, b, WET))).toEqual([]) // frame 1168 on a hold tick: no tick
    b.input.hold = false
    expect(drownEv(stepAt(g, b, WET)).map((e) => e.dmg)).toEqual([3]) // next live tick fires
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
    // Re-submersion: a FULL fresh 1168-frame window, then the ramp restarts at 3.
    stepAt(g, b, WET)
    for (let i = 0; i < 1167; i++) for (const e of stepAt(g, b, WET)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(93)
    const dmgs: number[] = []
    dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([3])
    expect(b.health).toBe(90)
  })
})
