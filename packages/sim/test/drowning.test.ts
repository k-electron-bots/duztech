import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'

// SUPERSEDED (row 1.223, oracle game-time t, fixtures/oracle/round-length/run-1..3.txt; see
// drowning-oracle-timing.test.ts): the original pins below read the rig frame as 10 ms (1168 frames,
// 97/98-frame gaps). Source and oracle give 12 s to the first hit and 1 s between hits; 1168/12 s = 97.3
// frames per game second, so the rig frame was about 10.28 ms. Values now: 1201st wet tick, 101-tick gaps.
// Issue #77, row 1.12 (rig-VERIFIED 20261203, drown1/2/3 + drown-surfacing-20261203.csv):
// first damage tick on the 1201st wet tick (12 s, was 1168 rig frames) after
// submersion (waterlevel 3), then ticks every 101 ticks (was 97/98 rig frames), ramp 3/4/5 steady,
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
  it('air window 12 s (1201st wet tick), then 3/4/5/5 steady at 101-tick gaps (source strict >); armor and punch untouched', () => {
    const { g, b } = mk()
    stepAt(g, b, WET)
    expect(b.move.waterLevel).toBe(3)
    const dmgs: number[] = []
    for (let i = 0; i < 1199; i++) dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([]) // still holding its breath through wet tick 1200 (12 s)
    expect(b.health).toBe(100)
    // +1 lands the first tick on wet tick 1201 exactly; each later gap pins the cadence and its
    // order: silence for gap-1 frames, then the tick on the last frame.
    for (const [gap, want] of [
      [1, 3],
      [101, 4],
      [101, 5],
      [101, 5],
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
    expect(b.kills).toBe(0) // world death: victim frags unchanged (PlayerKilled world branch) [R]
    expect(b.deaths).toBe(1)
  })

  it('a hold tick (stale water level) never fires or starts a drown tick', () => {
    const { g, b } = mk()
    stepAt(g, b, WET)
    for (let i = 0; i < 1199; i++) stepAt(g, b, WET)
    b.input.hold = true
    expect(drownEv(stepAt(g, b, WET))).toEqual([]) // wet tick 1201 on a hold tick: no tick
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
    for (let i = 0; i < 1400; i++) stepAt(g, b, WET) // two ticks taken: 3 + 4 (wet ticks 1201, 1302)
    expect(b.health).toBe(93)
    // Surface: ticks stop immediately. Row 1.227 (DMG_DROWNRECOVER, player.cpp:3216-3228, :5082-5087):
    // the 7 hp of unrecovered drowning damage is given back, +min(7, 10) on the surfacing tick itself.
    for (let i = 0; i < 2000; i++) for (const e of stepAt(g, b, dry)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(100)
    // Re-submersion: a FULL fresh 12 s window, then the ramp restarts at 3.
    stepAt(g, b, WET)
    for (let i = 0; i < 1199; i++) for (const e of stepAt(g, b, WET)) expect(e.t).not.toBe('drown')
    expect(b.health).toBe(100)
    const dmgs: number[] = []
    dmgs.push(...drownEv(stepAt(g, b, WET)).map((e) => e.dmg))
    expect(dmgs).toEqual([3])
    expect(b.health).toBe(97)
  })
})
