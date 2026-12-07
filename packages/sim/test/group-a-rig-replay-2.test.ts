import { describe, expect, it } from 'vitest'
import { FALL_DAMAGE_SCALE } from '../src/constants'
import { computeDamage, fallDamage, victimFlinch } from '../src/damage'
import { DROWN_FIRST_TICK, Game, type GameEvent, drownTickAt } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { weapon } from '../src/weapons'

/**
 * Group A independent replay, part 2 (rows 1.8 / 1.160 fall, 1.12 drowning, 1.35 kevlar, 1.37
 * flinch). Label: reviewed (source-derived) pending. Expected values are the rig MEASUREMENTS
 * recorded in docs/fidelity-coverage.md, not the replica's constants.
 */

describe('1.8 / 1.160 fall damage vs rig', () => {
  it('1.160 teleport ladder: floats (fv-500) x 0.208333 at fv 504/640/856/1168, linear past 1100', () => {
    const rig: [number, number][] = [
      [504, 0.8333],
      [640, 29.1666],
      [856, 74.1666],
      [1168, 139.1666],
    ]
    for (const [fv, dmg] of rig) expect(fallDamage(fv)).toBeCloseTo(dmg, 3)
    expect(Math.trunc(fallDamage(504))).toBe(0)
    expect(FALL_DAMAGE_SCALE).toBeCloseTo(100 / 600 / 0.8, 3)
  })
  it('1.160 discrete 100 fps kinematics: n frames -> fv 8n, drop 0.04 n (n+1) (63/80/107/146 frames)', () => {
    for (const [n, fv] of [
      [63, 504],
      [80, 640],
      [107, 856],
      [146, 1168],
    ] as const)
      expect(8 * n).toBe(fv)
    for (const [n, drop] of [
      [63, 164],
      [80, 264],
      [107, 464],
      [146, 864],
    ] as const)
      expect(Math.abs(0.04 * n * (n + 1) - drop)).toBeLessThan(6) // the rig teleport origin vs hull geometry adds a few u at long drops
  })
  it('1.8 five-point profile: implied fv 559.9/712.0/840.0/1056.0 -> 12.49/44.16/70.83/115.83; 100u and 159u drops -> 0', () => {
    const rig: [number, number][] = [
      [559.9, 12.49],
      [712.0, 44.16],
      [840.0, 70.83],
      [1056.0, 115.83],
    ]
    for (const [fv, dmg] of rig) expect(Math.abs(fallDamage(fv) - dmg)).toBeLessThan(0.05)
    expect(fallDamage(400)).toBe(0)
    expect(fallDamage(504)).toBeLessThan(1)
  })
})

describe('1.12 drowning vs rig', () => {
  const WET: [number, number, number] = [-1800, -600, -250]
  const run = () => {
    const g = new Game(loadArena(), 9)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.armor = 100
    a.health = 100
    a.move.pos = [...WET]
    a.move.vel = [0, 0, 0]
    const ticks: { t: number; dmg: number; hp: number }[] = []
    const start = g.tick
    for (let i = 0; i < 1168 + 97 * 6 + 10 && a.alive; i++) {
      const ev: GameEvent[] = g.step()
      for (const e of ev)
        if (e.t === 'drown') ticks.push({ t: g.tick - start, dmg: e.dmg, hp: a.health })
      a.move.pos = [...WET]
      a.move.vel = [0, 0, 0]
    }
    return { a, ticks }
  }
  // SUPERSEDED by oracle game-time t (frame-length correction, row 1.223): rig frames here were ~10.28 ms, so
  // 1168 frames = 12 s and 97/98 frames = 1 s of game time. Sim ticks are 10 ms.
  it('first tick after the 12 s air window (1200 ticks + strict >), ramp 3,4,5,5 with hp 97/93/88/83, armor bypassed', () => {
    expect(DROWN_FIRST_TICK).toBe(1200)
    const { a, ticks } = run()
    expect(ticks.slice(0, 4).map((x) => x.dmg)).toEqual([3, 4, 5, 5])
    expect(ticks.slice(0, 4).map((x) => x.hp)).toEqual([97, 93, 88, 83])
    expect(a.armor).toBe(100)
    expect(ticks[0]?.t).toBeGreaterThanOrEqual(1200)
    expect(ticks[0]?.t).toBeLessThanOrEqual(1202)
  })
  it('gaps are 101 ticks (1 s, source strict > pain_finished; rig 97/98 frames were 1 s at ~10.28 ms)', () => {
    expect([0, 1, 2, 3, 4].map((k) => drownTickAt(k + 1) - drownTickAt(k))).toEqual([
      101, 101, 101, 101, 101,
    ])
  })
  it('death clamps health at 0 (rig reads -2 reference-side)', () => {
    const g = new Game(loadArena(), 9)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.health = 2
    a.move.pos = [...WET]
    a.drownSince = g.tick - drownTickAt(0) + 1
    g.step()
    expect(a.alive).toBe(false)
    expect(a.health).toBe(0)
  })
})

describe('1.35 kevlar ratio vs rig (armored headshot at ~590u unless noted)', () => {
  const head = (id: string) => computeDamage(weapon(id), 'head', 590, { armor: 100, helmet: true })
  const near = (v: number, rig: number, tol = 2) =>
    expect(Math.abs(v - rig)).toBeLessThanOrEqual(tol)
  it('DEAGLE 126, AUG 85/82, P228 60, MAC10 42 (rig health, +-2)', () => {
    near(head('deagle').health, 126)
    near(head('aug').health, 83.5, 2.5)
    near(head('p228').health, 60)
    near(head('mac10').health, 42)
  })
  // Divergences found by this replay, fixed in the weapon-table PR (the pins were it.fails until then). The rig predictions use P90_DAMAGE 21 / FIVESEVEN 20 / SG552 range 0.955;
  // the replica table had p90 26 (range 0.85), fiveseven 32, sg552 range 0.98. See row 1.35 note.
  it('P90 armored headshot 55 (rig, P90_DAMAGE 21) (fixed to source)', () => {
    near(head('p90').health, 55)
  })
  it('P90 range modifier is the source 0.885 (was 0.85)', () => {
    expect(weapon('p90').rangeMod).toBe(0.885)
  })
  it('FIVESEVEN armored headshot 52 (rig, damage 20) (fixed to source)', () => {
    near(head('fiveseven').health, 52)
  })
  it('SG552 armored headshot 87 (rig, 33 x 0.955^1.184) (fixed to source)', () => {
    near(head('sg552').health, 87, 1)
  })
  it('refuted port values stay refuted: DEAGLE != 156, AUG not a one-shot kill, P90 != 36', () => {
    expect(head('deagle').health).toBeLessThan(140)
    expect(head('aug').health).toBeLessThan(100)
    expect(head('p90').health).toBeGreaterThan(45)
  })
  it('M249 headshot: dmg 120 -> health 90, armor consumed exactly 15 (ratio 0.75)', () => {
    const r = computeDamage(weapon('m249'), 'head', 590, { armor: 100, helmet: true })
    expect(r.health).toBe(90)
    expect(r.armorLoss).toBeCloseTo(15, 4)
  })
  it('SG550 armored arm hit at 292u: raw 69 -> health 50, armor 100 -> 90.5 (ratio 0.725)', () => {
    const r = computeDamage(weapon('sg550'), 'chest', 292, { armor: 100, helmet: false })
    expect(r.health).toBe(50)
    expect(Math.abs(100 - r.armorLoss - 90.5125)).toBeLessThan(0.05)
  })
  it('USP/MP5/TMP/UMP45/M3/XM1014 use the default 0.5 ratio', () => {
    for (const id of ['usp', 'mp5', 'tmp', 'ump45', 'm3', 'xm1014'])
      expect(weapon(id).armorRatio, id).toBeCloseTo(0.5, 6)
  })
  it('ratios USP 0.5 / M4A1 0.7 / AWP 0.975: health = trunc(ratio x raw), armor loss = (raw - ratio x raw) x 0.5 (rig raw ints measured at a harness range not recorded in the row, so raw comes from the replica table)', () => {
    for (const [id, ratio] of [
      ['usp', 0.5],
      ['m4a1', 0.7],
      ['awp', 0.975],
    ] as const) {
      const w = weapon(id)
      const raw = computeDamage(w, 'chest', 0, { armor: 0, helmet: false }).health
      const r = computeDamage(w, 'chest', 0, { armor: 100, helmet: false })
      expect(r.health).toBe(Math.trunc(ratio * raw))
      expect(r.armorLoss).toBeCloseTo((raw - ratio * raw) * 0.5, 4)
    }
  })
})

describe('1.37 chest/stomach flinch vs rig', () => {
  const none = { armor: 0, helmet: false }
  it('chest 22.99 -> -2.299; stomach 38.75 -> -3.874 (clamp -4)', () => {
    expect(victimFlinch('chest', 22.99, none, () => 0)?.x).toBeCloseTo(-2.299, 3)
    expect(victimFlinch('stomach', 38.75, none, () => 0)?.x).toBeCloseTo(-3.875, 2)
    expect(victimFlinch('chest', 400, none, () => 0)?.x).toBe(-4)
  })
  it('suppressed while kevlar is equipped', () => {
    expect(victimFlinch('chest', 22.99, { armor: 100, helmet: false }, () => 0)).toBeNull()
  })
})
