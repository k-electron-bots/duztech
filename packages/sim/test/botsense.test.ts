import { describe, expect, it } from 'vitest'
import { botThink } from '../src/bot'
import { CLUE_TTL, botHear, freshHeard, senseOf } from '../src/botsense'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

const map = loadArena()
function duel(seed = 1) {
  const g = new Game(map, seed)
  g.awaitingStart = false
  g.addPlayer(1, 't', 'T', true)
  g.addPlayer(2, 'ct', 'CT', true)
  g.addPlayer(3, 't2', 'T', true)
  g.step() // spawns everyone
  for (const p of g.players.values()) p.move.vel = [250, 0, 0] // running: footsteps are audible (speed over 150)
  return {
    g,
    t: g.players.get(1) as Player,
    ct: g.players.get(2) as Player,
    mate: g.players.get(3) as Player,
  }
}
const step = (id: number, volume = 0.65): GameEvent =>
  ({ t: 'step', id, volume, surface: 'concrete' }) as GameEvent
const at = (p: Player, d: number): Vec3 => [p.move.pos[0] + d, p.move.pos[1], p.move.pos[2]]

describe('bot hearing (slice 3)', () => {
  it('hears an enemy footstep in range and places it roughly', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 500)
    botHear(g, [step(2)], new Rng(1))
    const c = senseOf(t).heard
    expect(c).not.toBeNull()
    expect(
      Math.hypot(
        (c as { pos: Vec3 }).pos[0] - ct.move.pos[0],
        (c as { pos: Vec3 }).pos[1] - ct.move.pos[1],
      ),
    ).toBeLessThan(500 * 0.2 * 1.5)
  })

  it('does not hear a footstep out of range, a quiet one, a teammate, or a dead enemy', () => {
    const { g, t, ct, mate } = duel()
    ct.move.pos = at(t, 1500)
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    ct.move.pos = at(t, 500)
    mate.move.pos = at(t, 100)
    botHear(g, [step(3)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    ct.alive = false
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
  })

  it('hears shots further than steps', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 1800)
    const shot = (silenced: boolean): GameEvent =>
      ({
        t: 'shot',
        id: 2,
        from: ct.move.pos,
        dirs: [],
        ends: [],
        worldHits: [],
        silenced,
      }) as GameEvent
    botHear(g, [shot(false)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
    senseOf(t).heard = null
    ct.move.pos = at(t, 2500) // past the 2000 shot range
    botHear(g, [shot(false)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
  })

  it('the placement of a sound is off by some distance, not exact', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 1000)
    let off = 0
    for (let s = 1; s <= 5; s++) {
      senseOf(t).heard = null
      botHear(g, [step(2, 1)], new Rng(s))
      const c = senseOf(t).heard as { pos: Vec3 }
      off += Math.hypot(c.pos[0] - ct.move.pos[0], c.pos[1] - ct.move.pos[1])
    }
    expect(off / 5).toBeGreaterThan(20)
  })

  it('hearing range is 3D: a footstep too far overhead is not heard though the ground distance is in range', () => {
    const { g, t, ct } = duel()
    ct.move.pos = [t.move.pos[0] + 500, t.move.pos[1], t.move.pos[2] + 1000] // 1118u away, range 1100u
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    ct.move.pos = [t.move.pos[0] + 500, t.move.pos[1], t.move.pos[2] + 300] // 583u away
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })

  it('a bot clears a clue it has reached (under 96u across, under 48u up) and keeps one it has not', () => {
    for (const [dx, dz, cleared] of [
      [80, 0, true],
      [130, 0, false],
      [0, 60, false],
      [60, 40, true],
    ] as const) {
      const { g, t } = duel()
      t.guns = { 3: t.guns[3], 2: t.guns[2], 1: t.guns[1] ?? t.guns[2] }
      senseOf(t).heard = {
        pos: [t.move.pos[0] + dx, t.move.pos[1], t.move.pos[2] + dz],
        tick: g.tick - 100, // old enough to have been reacted to (spec 010 B2)
        priority: 0,
      }
      botThink(g, t, new Rng(1), 0.6)
      expect(senseOf(t).heard === null).toBe(cleared)
    }
  })

  it('a clue is fresh through CLUE_TTL ticks and stale one tick later', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 300)
    botHear(g, [step(2)], new Rng(1))
    expect(freshHeard(t, g.tick + CLUE_TTL)).not.toBeNull()
    expect(freshHeard(t, g.tick + CLUE_TTL + 1)).toBeNull()
  })

  it('a clue goes stale', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 300)
    botHear(g, [step(2)], new Rng(1))
    expect(freshHeard(t, g.tick)).not.toBeNull()
    expect(freshHeard(t, g.tick + CLUE_TTL + 1)).toBeNull()
  })
})

/** First tick a bot sees the enemy (-1 if never). The enemy stands still out of sight; a noisy one fires a shot every 40 ticks (heard from 2200u). */
function huntRun(seed: number, noisy: boolean, spot: Vec3): number {
  const g = new Game(map, seed)
  g.awaitingStart = false
  const rng = new Rng(seed)
  g.addPlayer(1, 't', 'T', true)
  g.addPlayer(2, 'ct', 'CT', false)
  const t = g.players.get(1) as Player
  const ct = g.players.get(2) as Player
  for (let k = 0; k < 2400; k++) {
    ct.move.pos = [...spot] as Vec3
    ct.move.vel = [0, 0, 0]
    ct.health = 100
    botThink(g, t, rng, 0.6)
    const ev = g.step()
    if (noisy && k % 40 === 0)
      ev.push({
        t: 'shot',
        id: 2,
        from: spot,
        dirs: [],
        ends: [],
        worldHits: [],
        silenced: false,
      } as GameEvent)
    botHear(g, ev, rng)
    const eye = g.eyePos(t)
    const dx = ct.move.pos[0] - eye[0]
    const dy = ct.move.pos[1] - eye[1]
    const dz = ct.move.pos[2] + 48 - eye[2]
    const d = Math.hypot(dx, dy, dz)
    if (g.map.world.raycast(eye, [dx / d, dy / d, dz / d], d) >= d - 1) return k
  }
  return -1
}

/** Nodes spread over the CT half where the enemy stands still (picked by a scan: out of sight of the T spawn). */
const SPOTS: Vec3[] = [
  [-2368, -416, -64],
  [-2240, -672, -64],
  [-2336, -800, -64],
  [-2433, -609, -64],
  [-2433, -319, -64],
  [-2369, -897, -64],
  [-2175, -351, -64],
  [-2497, -865, -64],
  [-2530, -609, -64],
  [-2336, -222, -64],
  [-2594, -287, -64],
]

describe('bot hunting (slice 3)', () => {
  it('a team finds an enemy out of sight by sweeping stale areas, and hearing shots does not slow it', () => {
    const seeds = [1, 2, 3, 4, 5, 6] // 66 runs (was seeds 1,2: 22 runs)
    const run = (noisy: boolean) => SPOTS.flatMap((sp) => seeds.map((s) => huntRun(s, noisy, sp)))
    const noisy = run(true)
    const silent = run(false)
    // a run that never finds the enemy counts as the full 2400 ticks
    const mean = (a: number[]) => a.reduce((x, y) => x + (y < 0 ? 2400 : y), 0) / a.length
    console.log(
      'HUNT mean ticks noisy',
      Math.round(mean(noisy)),
      'silent',
      Math.round(mean(silent)),
    )
    // Measured over these spots (22 runs). Before the team cleared map (botcleared.ts): noisy 794, silent 1188 ticks, so noise
    // mattered a lot (0.67). With it: noisy 794, silent 732. A silent team now sweeps the places nobody has been to
    // and finds a still enemy 38% sooner, about as fast as one that heard shots. The bounds: silent hunting stays well under
    // the old number, and hearing is not worse than silence by more than a quarter.
    // RESTATED 12-06 (respawn-fall, row 1.207). The old bound 891 (1188 x 0.75) was tuned on seeds 1,2 (22 runs) and had 3.5 ticks of
    // margin: on fresh seeds 3-6 main alone gives silent 898.7. Bound = main's pooled 66-run silent mean 895.0 + 2 standard errors
    // (sd 353, SE 43.4) = 982, rule fixed from main's distribution only. Branch silent mean 937.7 / noisy 898.3 (main: 895.0 / 929.8).
    // The shift is 24.0 ticks of landing delay (pure-delay probe B: silent +24.0, noisy -15.1) plus a residual (+18.7 silent, -16.4
    // noisy) from the bot moving through the fall; spawn height alone changes nothing (probe A: +0.0 / +0.5), so no perception change.
    // This bound is a gross-regression tripwire only: it sits ~87 ticks above main's mean, so it cannot detect a 40-tick behavioural
    // shift like the respawn-fall one. That +42.7 (silent) is a known, explained shift recorded in the PR, not certified by this guard.
    // Fresh confirmation (seeds 7-10, 44 paired runs, chosen and logged before the run): main silent 887.5, branch silent 913.0
    // (paired shift +25.4, SE 21.1); noisy main 975.3, branch 891.6.
    expect(mean(silent)).toBeLessThan(982)
    expect(mean(noisy)).toBeLessThan(mean(silent) * 1.25)
  }, 120000)
})
