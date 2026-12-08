import { describe, expect, it } from 'vitest'
import { type Body, chainBaseDamages, computeDamage, traceShotMulti } from '../src/damage'
import { Game, type GameEvent } from '../src/game'
import { deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { AMMO, type PenSpec, PLAYER_PASS_MULT } from '../src/penetration'
import { weapon } from '../src/weapons'

/**
 * Row 1.119: player-body penetration - a bullet passes through one player into a second.
 *
 * VERIFIED sub-case (rig 2026-12-03, row 1.106 underwater double-hit): legs 23.25 then chest 22.00
 * = per-segment int-truncated chain floor(seg1) 31 -> x0.75 player pass -> floor(seg2 falloff) 22.
 * The x0.75 pass cost is "the known player-penetration rule" (coverage row 1.119). The chain rule
 * (review r1, FireBullets3/player.cpp TraceAttack): iCurrentDamage is an int; after each hit it
 * does *= 0.75 which TRUNCATES, and the next hit applies rangeMod^(seg/500) with seg the length of
 * that segment only, measured from the previous hit's exit point. The pass consumes one
 * penetration count like a wall (AWP pen 3 = two passes) and charges no distance budget [R].
 * FF-off teammates BLOCK the bullet harmlessly (rig 12-03, binary wins over the source read): the
 * trace stops at a friendly body - no damage, no pass count, no post-teammate segments (row 1.88).
 * Wall segments keep their
 * VERIFIED per-segment travel losses and reset the falloff origin to the wall exit. Open rig
 * question: this rule gives deagle 800/1000u 38,25 where a source-comment reading says 26 -
 * queued for the builder's two-body rig ladder.
 */

const arena = loadArena()
const FLOOR = -64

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
    )
    expect(r.hits.map((h) => [h.target, h.group])).toEqual([
      [2, 'chest'],
      [3, 'chest'],
    ])
    // pen 2 = one pass: the bullet stops in the second body, which is also the terminal.
    expect(r.terminal).toMatchObject({ kind: 'player', target: 3 })
  })

  it('a passed hit carries its hitbox exit distance (the next segment falloff origin)', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3)],
      1,
      8192,
      spec('m4a1'),
    )
    const h1 = r.hits[0] as { dist: number; exit?: number }
    // Source FireBullets3: the next segment starts 42u past the hit point (not at the box exit).
    expect(h1.exit).toBeDefined()
    expect((h1.exit as number) - h1.dist).toBeCloseTo(42, 9)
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
    )
    expect(r.hits.map((h) => h.target)).toEqual([2])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2 })
  })

  it('the maxDist guard still applies after a pass: a second body past maxDist is never traced', () => {
    const r = traceShotMulti(
      arena.world,
      ORIGIN,
      DIR,
      [at(180, 2), at(380, 3)],
      1,
      250,
      spec('m4a1'),
    )
    expect(r.hits.map((h) => h.target)).toEqual([2])
    expect(r.terminal).toMatchObject({ kind: 'none', dist: 250 })
  })

  it.fails('one player, stacked boxes - a vertical ray chains head -> legs: the 42u jump from the head entry (z 68.70, per-bone seq 19 Bip01 Head top) lands at z 26.70, inside the R Thigh box (M4A1 pen 2 = one pass)', () => {
    const b = at(0, 2)
    // Re-derived 12-05: the column is x -1.8 (body frame) - inside both the head (x [-2.98,2.22])
    // and the R Thigh (x [-9.15,-0.60], y [-7.00,2.82], z [18.42,35.42]); the centre column now
    // passes BETWEEN the per-bone thighs (docs/hitbox-bone-armed-frame0.md, seq 19).
    // RE-AIMED 12-06 (live-pose lane, revised onehanded table): head and thigh now overlap in plan only in a sliver at body-frame
    // x 8, y 4.5 (probed on a 1u grid; the old x -1.8 column is chest/stomach). Aim moved only; both groups and the chain are unchanged.
    // CLASSIFIED 12-08 (full-suite sweep after the ede3a42 standing-table replacement): the x 8 / y 4.5 column was an
    // artifact of the 12-06 hand table. Under the dump-derived STANDING_ONEHANDED table + exact per-axis margins the head's
    // y reach is [-3.31, 2.83] + margin (~3.6), so y 4.5 no longer enters the head; the column resolves an arm box. The
    // chain itself is unjudged geometry: head-thigh plan overlap now lives at x [4.08,7.05] y [-3.31,-0.43] (bone 46) with
    // chest/stomach startsolid in between, so the re-aim needs a rig-confirmed cell, not a hand pin. it.fails pending
    // that cell (ledger row via parity); NOT re-pinned to sim output.
    const r = traceShotMulti(
      arena.world,
      [b.pos[0] + 8, b.pos[1] + 4.5, b.pos[2] + 172],
      [0, 0, -1],
      [b],
      1,
      8192,
      spec('m4a1'),
    )
    expect(r.hits.map((h) => h.group)).toEqual(['head', 'legs'])
    expect(r.terminal).toMatchObject({ kind: 'player', target: 2, group: 'legs' })
  })
})

describe('chainBaseDamages (the per-hit base chain)', () => {
  const m4 = weapon('m4a1')
  const awp = weapon('awp')
  // Synthetic wall-free hits; the body exit trails the entry by ~20u along the ray.
  const hit = (odV: number): { od: number; dist: number; exit: number } => ({
    od: odV,
    dist: odV,
    exit: odV + 20,
  })

  it('M4A1 at 180u/380u: [31, 22] - the rig 31 -> 22 (floor(31x0.75)=23, then per-segment falloff)', () => {
    expect(chainBaseDamages(m4.damage, m4.rangeMod, [hit(180), hit(380)])).toEqual([31, 22])
    // Mutant guard: dropping the pass cost entirely gives 30.
    expect(Math.floor(31 * 0.97 ** (180 / 500))).toBe(30)
  })

  it('AWP at 180/380/560: [114, 84, 62]', () => {
    expect(chainBaseDamages(awp.damage, awp.rangeMod, [hit(180), hit(380), hit(560)])).toEqual([
      114, 84, 62,
    ])
  })

  it('AWP at 1500/1700/1900: [111, 82, 60] - the per-segment + truncation discriminator', () => {
    expect(chainBaseDamages(awp.damage, awp.rangeMod, [hit(1500), hit(1700), hit(1900)])).toEqual([
      111, 82, 60,
    ])
    // Cumulative-falloff mutant (falloff from the muzzle at hit 2) gives 80, not 82.
    expect(Math.floor(Math.floor(111 * 0.75) * 0.99 ** (1700 / 500))).toBe(80)
    // No-truncation mutant (float carry through the x0.75) gives 61 at hit 3, not 60.
    expect(Math.floor(82 * PLAYER_PASS_MULT * 0.99 ** (180 / 500))).toBe(61)
  })

  it('deagle rig ladder (12-03): head at 307.3u = 188 exactly; leg through a second body after a 796u gap = 18.75 exactly', () => {
    const deagle = weapon('deagle')
    const victim = { armor: 0, helmet: false }
    // trunc BEFORE the hitgroup multiplier (rig): trunc(54 x 0.81^(307.3/500)) = trunc(47.44) = 47,
    // then x4 head = 188 exactly.
    const [d1] = chainBaseDamages(deagle.damage, deagle.rangeMod, [
      { od: 307.3, dist: 307.3, exit: 307.3 + 20 },
    ])
    expect(d1).toBe(47)
    expect(computeDamage(deagle, 'head', 0, victim, d1 as number, 1).health).toBe(188)
    // Two bodies: 47 -> x0.75 pass -> per-segment falloff over the 796u gap -> trunc 25 -> x0.75
    // leg = 18.75 EXACT (rig). The cumulative origin-distance model (19.08 float / 18 trunc) is
    // refuted by the rig. This geometry cannot separate the trunc-after-x0.75 sub-question (35.0
    // vs 35.25 both truncate to 25 after the gap falloff); that stays open (row 1.119).
    const h1 = { od: 307.3, dist: 307.3, exit: 307.3 + 20 }
    const h2 = { od: 307.3 + 20 + 796, dist: 307.3 + 20 + 796 }
    const [b1, b2] = chainBaseDamages(deagle.damage, deagle.rangeMod, [h1, h2])
    expect([b1, b2]).toEqual([47, 25])
    // Rig raw D-row (builder 12-03): the Ham hook logs the damage FLOAT 18.7499 at the legs and
    // health moved 100.0 -> 82.0 = 18 = trunc(18.75) - the health path's trunc-after-multiplier
    // (issues #30/#32: 38.75 -> 38, 23.25 -> 23) holds on top. Body1 the same frame: float 188.0,
    // health loss 188.
    const leg = computeDamage(deagle, 'legs', 0, victim, b2 as number, 1)
    expect(leg.flinchDamage).toBe(18.75)
    expect(leg.health).toBe(18)
  })

  it('AK through an 8.8u concrete wall, head at 236u total: 16.0 pre-hitgroup, 64.0 head (rig 12-03, wall-then-player)', () => {
    // Rig-VERIFIED outcome (builder 30e4be4): post-wall pre-hitgroup 16.0, then x4 head = 64.0;
    // trunc before the hitgroup multiplier confirmed on a wall chain too. The rig's muzzle-to-face
    // split was not recorded, so the GEOMETRY here is ours, not the rig's: d1=60 is a representative
    // choice and the pin is robust to it - the approach floor reads 35 for any face under ~697u and
    // the exit segment reads 16 for any gap under ~1507u, so the exact face distance cannot flip it.
    const ak = weapon('ak47')
    // Reference AK ammo is 762nato (power 39): jump = int(39 x 0.25) = 9. The pin is insensitive
    // to this value (any exit segment under ~1507u reads 16), so it only shifts exitDist.
    const jump = Math.floor(39 * 0.25)
    const d1 = 60 // representative muzzle-to-face distance (rig's exact split unmeasured)
    const exitDist = d1 + 8.8 + jump
    const walls = [{ dist: d1, dmgMod: 0.5, exitDist }]
    const [d] = chainBaseDamages(ak.damage, ak.rangeMod, [
      { od: 236, dist: 236, path: { walls, finalDist: 236 - exitDist } },
    ])
    expect(d).toBe(16)
    const r = computeDamage(ak, 'head', 0, { armor: 0, helmet: false }, d as number, 1)
    expect(r.health).toBe(64)
    // Mutant guard: skipping the approach travel-loss floor gives 17 (36 x 0.5 = 18 -> 17 after
    // the exit-segment falloff), not 16.
    expect(Math.floor(Math.floor(36 * 0.5) * 0.98 ** ((236 - exitDist) / 500))).toBe(17)
  })

  it('wall chain then player pass: 32 > wall > 14, then floor(14x0.75) and per-segment falloff into the second', () => {
    const walls = [{ dist: 15.9, dmgMod: 0.5, exitDist: 31.9 }]
    const h1 = { od: 0, dist: 31.9 + 16, exit: 31.9 + 36, path: { walls, finalDist: 16 } }
    const h2 = { od: 0, dist: 31.9 + 216, path: { walls, finalDist: 216 } }
    expect(chainBaseDamages(32, 0.97, [h1, h2])).toEqual([14, 9])
  })

  it('the wall exit resets the falloff origin (mutant: falloff from the shot origin instead)', () => {
    const walls = [{ dist: 15.9, dmgMod: 0.5, exitDist: 31.9 }]
    const h1 = { od: 0, dist: 531.9, path: { walls, finalDist: 500 } }
    // Per-segment from the wall exit: floor(49 x 0.9^(500/500)) = 44; from the shot origin: 43.
    expect(chainBaseDamages(100, 0.9, [h1])).toEqual([44])
    expect(Math.floor(49 * 0.9 ** (531.9 / 500))).toBe(43)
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
    const { g, a, d } = mk()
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
    // Re-aimed 12-06 for the live pose (same hitgroup, chest): the rig victims face the teleport heading, so the chest window
    // on this diagonal is z 44..46 at lateral -10..-12 (perpendicular, 2D); aim z 45, lateral -11 (was the z 51 centre).
    const dx = (g.players.get(3)?.move.pos[0] as number) + DIR[1] * 11 - e[0]
    const dy = (g.players.get(3)?.move.pos[1] as number) - DIR[0] * 11 - e[1]
    const dz = (g.players.get(3)?.move.pos[2] as number) + 45 - e[2]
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

  it('a DEAD teammate in the line does not block: the enemy behind is hit (alive-guard mutant)', () => {
    // The block applies to LIVING teammates only; a corpse is not a body the trace sees.
    const g = new Game(map, 8)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const m = g.addPlayer(2, 'mate', 'T')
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
    m.alive = false
    m.health = 0
    const e = g.eyePos(a)
    const dx = c.move.pos[0] + DIR[1] * 6 - e[0] // re-aimed 12-06 for the live pose: chest at z 45, lateral -6 (this rig's single-victim window is lateral -8..-4)
    const dy = c.move.pos[1] - DIR[0] * 6 - e[1]
    const dz = c.move.pos[2] + 45 - e[2]
    const yaw = (Math.atan2(dy, dx) * 180) / Math.PI
    const pitch = (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
    setInput(g, 1, yaw, pitch, true)
    const ev: GameEvent[] = g.step()
    const hits = ev.filter((x) => x.t === 'hit')
    expect(hits.map((x) => [x.target, x.group, x.dmg])).toEqual([[3, 'chest', 31]])
    expect(c.health).toBe(100000 - 31)
  })

  it('an FF-off teammate BLOCKS the bullet harmlessly: it stops at him, enemy behind takes nothing (rig 12-03, row 1.88)', () => {
    // Rig (builder FF-off two-target ladder, binary wins over the source read): the bullet STOPS
    // at the teammate - no post-teammate trace segments, zero health lost, no pass cost.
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
    setInput(g, 1, yaw, pitch, true)
    const ev: GameEvent[] = g.step()
    // No hit events at all: the mate takes nothing and the bullet never reaches the enemy.
    expect(ev.filter((x) => x.t === 'hit')).toEqual([])
    expect(g.players.get(2)?.health).toBe(hpMate)
    expect(c.health).toBe(100000)
  })
})
