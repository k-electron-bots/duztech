import { describe, expect, it } from 'vitest'
import { type Body, chainBaseDamages, computeDamage, traceShotMulti } from '../src/damage'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { AMMO, type PenSpec, PLAYER_PASS_MULT } from '../src/penetration'
import { weapon } from '../src/weapons'

/**
 * Row 1.119: player-body penetration - a bullet passes through one player into a second.
 *
 * VERIFIED sub-case (rig 2026-12-03, row 1.106 underwater double-hit): legs 23.25 then chest 22.00
 * = per-segment int-truncated chain floor(seg1) 31 -> x0.75 player pass -> floor(seg2 falloff) 22.
 * The x0.75 pass cost is "the known player-penetration rule" (coverage row 1.119). [R] source-read,
 * not rig-measured: the pass consumes one penetration count like a wall (AWP pen 3 = two passes),
 * charges no distance budget, and each hit's falloff multiplies the CHAINED damage by
 * rangeMod^(origin-to-victim/500) - cumulative from the falloff origin, not from the previous hit
 * (this is the only arithmetic that reproduces the recorded 31 -> 22 on the stacked double-hit).
 * Wall segments keep their VERIFIED per-segment distances and reset the falloff origin.
 */

const arena = loadArena()
const FLOOR = -64
const none = { armor: 0, helmet: false }

const spec = (id: string): PenSpec => {
  const f = weapon(id).fire as { penetration: number; bullet: string }
  return { count: f.penetration, ...(AMMO[f.bullet] as { power: number; distance: number }) }
}

// The proven clear-LOS diagonal from the glock-burst harness: (-2200,-300) toward (-2501.5,-748).
const ORIGIN: [number, number, number] = [-2200, -300, FLOOR + 53]
const DIR: [number, number, number] = [-0.558315, -0.829608, 0] // ~[-301.5, -448, 0] normalized
const at = (d: number, id: number): Body => ({
  id,
  pos: [ORIGIN[0] + DIR[0] * d, ORIGIN[1] + DIR[1] * d, FLOOR],
  ducked: false,
  health: 100,
  armor: 0,
  helmet: false,
  alive: true,
})
// od as resolveShot computes it: attacker feet to victim feet (both on the z=-64 floor).
const od = (b: Body): number => Math.hypot(b.pos[0] - -2200, b.pos[1] - -300, b.pos[2] - FLOOR)

describe('traceShotMulti through players on the open diagonal', () => {
  it('M4A1 (pen 2) hits two stacked enemies: chest then chest', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3)],
      1,
      8192,
      spec('m4a1'),
      () => true,
    )
    expect(r.hits.map((h) => [h.target, h.group])).toEqual([
      [2, 'chest'],
      [3, 'chest'],
    ])
    // pen 2 = one pass: the bullet stops in the second body, which is also the terminal.
    expect(r.terminal).toMatchObject({ kind: 'player', target: 3 })
  })

  it('AWP (pen 3) chains three enemies and stops: a fourth body behind them is never hit', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3), at(560, 4), at(740, 5)],
      1,
      8192,
      spec('awp'),
      () => true,
    )
    expect(r.hits.map((h) => h.target)).toEqual([2, 3, 4])
  })

  it('USP (pen 1) stops at the first player: no pass, second enemy untouched', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3)],
      1,
      8192,
      spec('usp'),
      () => true,
    )
    expect(r.hits.map((h) => h.target)).toEqual([2])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2 })
  })

  it('a non-penetrable body (teammate with FF off) blocks the bullet outright', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3)],
      1,
      8192,
      spec('m4a1'),
      (id) => id !== 2, // id 2 is a teammate: hit, but never passed through
    )
    expect(r.hits.map((h) => h.target)).toEqual([2])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2 })
  })

  it('the rig case: one player, stacked boxes - vertical ray chains head -> chest (M4A1 pen 2 = one pass)', () => {
    const b = at(0, 2)
    const r = traceShotMulti(
      arena.world,
      [b.pos[0], b.pos[1], b.pos[2] + 172],
      [0, 0, -1],
      [b],
      1,
      8192,
      spec('m4a1'),
      () => true,
    )
    expect(r.hits.map((h) => h.group)).toEqual(['head', 'chest'])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2, group: 'chest' })
  })
})

describe('chainBaseDamages (the per-hit base chain)', () => {
  const m4 = weapon('m4a1')
  const awp = weapon('awp')
  const hit = (odV: number): { od: number; dist: number; path?: undefined } => ({
    od: odV,
    dist: odV,
    path: undefined,
  })

  it('M4A1 at 180u/380u: [31, 22] - the recorded 31 -> 22 shape (floor 31, x0.75, floor cumulative falloff)', () => {
    expect(chainBaseDamages(m4.damage, m4.rangeMod, [hit(180), hit(380)])).toEqual([31, 22])
    // Mutant guards: no pass cost would give 30; segment-only falloff (380-180) would give 22 by
    // coincidence here - the AWP ladder below is the discriminator for the cumulative rule.
    expect(Math.floor(31 * 0.97 ** (200 / 500))).toBe(30)
  })

  it('AWP at 180/380/560: [114, 84, 62] - separates cumulative falloff from segment falloff at hit 2', () => {
    expect(chainBaseDamages(awp.damage, awp.rangeMod, [hit(180), hit(380), hit(560)])).toEqual([
      114, 84, 62,
    ])
    // segment-falloff mutant at hit 2: floor(114 x 0.75 x 0.99^(200/500)) = 85, not 84
    expect(Math.floor(114 * PLAYER_PASS_MULT * 0.99 ** (200 / 500))).toBe(85)
  })

  it('wall chain then player pass: the recorded 8u-wall chain 32>31>15>14, then x0.75 into a second player', () => {
    const walls = [{ dist: 15.9, dmgMod: 0.5, exitDist: 31.9 }]
    const h1 = { od: 0, dist: 31.9 + 16, path: { walls, finalDist: 16 } }
    const h2 = { od: 0, dist: 31.9 + 216, path: { walls, finalDist: 216 } }
    expect(chainBaseDamages(32, 0.97, [h1, h2])).toEqual([14, 10])
  })

  it('PLAYER_PASS_MULT is 0.75 (the known player-penetration rule; mutant: dropping it is caught above)', () => {
    expect(PLAYER_PASS_MULT).toBe(0.75)
  })
})

describe('Game loop: one bullet, two victims', () => {
  const map = loadArena()
  const mk = () => {
    const g = new Game(map, 8)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    const c = g.addPlayer(3, 'c', 'CT')
    const d = g.addPlayer(4, 'd', 'CT')
    g.step() // all spawn
    return { g, a, b, c, d }
  }
  const setInput = (g: Game, id: number, yaw: number, pitch: number, fire: boolean) => {
    const pl = g.players.get(id)
    if (!pl) throw new Error('x')
    pl.input = {
      ...pl.input,
      fire,
      firePresses: fire ? 1 : 0,
      cmd: { ...pl.input.cmd, yaw, pitch },
    }
  }
  const place = (g: Game, id: number, d: number) => {
    const pl = g.players.get(id)
    if (!pl) throw new Error('x')
    pl.move.pos = [-2200 + DIR[0] * d, -300 + DIR[1] * d, FLOOR]
    pl.health = 100000
    pl.armor = 0 // CTs spawn with kevlar; the chain numbers are unarmored chest x1.0
    pl.helmet = false
  }

  it('M4A1: 31 to the 180u chest, 22 through him into the 380u chest, nothing reaches 560u (pen 2 spent)', () => {
    const { g, a, b, c, d } = mk()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    deployGun(a.guns[1], 0)
    place(g, 1, 0)
    place(g, 2, 180)
    place(g, 3, 380)
    place(g, 4, 560)
    for (let i = 0; i < 80; i++) g.step()
    place(g, 2, 180)
    place(g, 3, 380)
    place(g, 4, 560)
    // Aim at the far chest; all three are collinear on the diagonal.
    const e = g.eyePos(a)
    const dx = (g.players.get(3)?.move.pos[0] as number) - e[0]
    const dy = (g.players.get(3)?.move.pos[1] as number) - e[1]
    const dz = (g.players.get(3)?.move.pos[2] as number) + 51 - e[2]
    const yaw = (Math.atan2(dy, dx) * 180) / Math.PI
    const pitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
    const hp4 = d.health
    setInput(g, 1, yaw, pitch, true)
    const ev: GameEvent[] = g.step()
    const hits = ev.filter((x) => x.t === 'hit')
    expect(hits.map((x) => [x.target, x.group, x.dmg])).toEqual([
      [2, 'chest', 31],
      [3, 'chest', 22],
    ])
    expect(d.health).toBe(hp4) // pen 2 = one pass only
  })

  it('a teammate in the line blocks the bullet (FF off): the enemy behind is unharmed', () => {
    const g = new Game(map, 8)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'mate', 'T')
    const c = g.addPlayer(3, 'c', 'CT')
    g.step()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    deployGun(a.guns[1], 0)
    place(g, 1, 0)
    place(g, 2, 180)
    place(g, 3, 380)
    for (let i = 0; i < 80; i++) g.step()
    place(g, 2, 180)
    place(g, 3, 380)
    const e = g.eyePos(a)
    const dx = c.move.pos[0] - e[0]
    const dy = c.move.pos[1] - e[1]
    const dz = c.move.pos[2] + 51 - e[2]
    const yaw = (Math.atan2(dy, dx) * 180) / Math.PI
    const pitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
    const hpMate = g.players.get(2)?.health as number
    const hpC = c.health
    setInput(g, 1, yaw, pitch, true)
    g.step()
    expect(g.players.get(2)?.health).toBe(hpMate) // FF off: the teammate takes nothing...
    expect(c.health).toBe(hpC) // ...and the bullet stops in him
  })
})
