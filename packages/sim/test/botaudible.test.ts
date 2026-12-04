import { describe, expect, it } from 'vitest'
import { audible } from '../src/botaudible'
import { botHear, senseOf } from '../src/botsense'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// Source: game_shared/bot/bot_util.cpp:639-760 IsGameEventAudible, bot/cs_bot_event.cpp:326-430 OnAudibleEvent.
const map = loadArena()
function duel() {
  const g = new Game(map, 1)
  g.awaitingStart = false
  g.addPlayer(1, 't', 'T', true)
  g.addPlayer(2, 'ct', 'CT', true)
  g.step()
  return { g, t: g.players.get(1) as Player, ct: g.players.get(2) as Player }
}
const at = (p: Player, d: number): Vec3 => [p.move.pos[0] + d, p.move.pos[1], p.move.pos[2]]
const step = (id: number, volume = 0.65): GameEvent =>
  ({ t: 'step', id, volume, surface: 'concrete' }) as GameEvent
const shot = (p: Player, silenced = false): GameEvent =>
  ({
    t: 'shot',
    id: p.id,
    from: p.move.pos,
    dirs: [],
    ends: [],
    worldHits: [],
    silenced,
  }) as GameEvent
const run = (p: Player, speed = 250) => {
  p.move.vel = [speed, 0, 0]
}

describe('audibility table (IsGameEventAudible)', () => {
  it('footsteps carry 1100 whatever their volume, at low priority', () => {
    expect(audible({ t: 'step' })).toEqual({ range: 1100, priority: 0 })
  })
  it('gunfire is high priority; the range depends on the weapon and the silencer', () => {
    const r = (weaponId: string, silenced = false) =>
      audible({ t: 'shot', weaponId, silenced })?.range
    expect(r('usp')).toBe(2000)
    expect(r('usp', true)).toBe(1000)
    expect(r('m4a1')).toBe(2000)
    expect(r('m4a1', true)).toBe(1000)
    expect(r('glock18')).toBe(2000)
    expect(r('glock18', true)).toBe(2000)
    expect(r('knife')).toBe(1000)
    expect(r('tmp')).toBe(1000)
    expect(r('awp')).toBe(99999)
    expect(audible({ t: 'shot', weaponId: 'awp', silenced: false })?.priority).toBe(2)
  })
})

describe('botHear uses the source ranges', () => {
  it('a footstep is heard inside 1100 and not at 1100 (strict), at any volume', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 1099)
    botHear(g, [step(2, 0.2)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
    senseOf(t).heard = null
    ct.move.pos = at(t, 1100)
    botHear(g, [step(2, 1.5)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
  })
  it('a footstep needs horizontal speed over 150: 150 is silent, 151 is heard', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 500)
    run(ct, 150)
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    run(ct, 151)
    botHear(g, [step(2)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })
  it('a silenced USP is heard at 999 and not at 1000; unsilenced at 1999 and not 2000', () => {
    const { g, t, ct } = duel()
    ct.slot = 2
    const d = (n: number, sil: boolean) => {
      senseOf(t).heard = null
      ct.move.pos = at(t, n)
      botHear(g, [shot(ct, sil)], new Rng(1))
      return senseOf(t).heard !== null
    }
    expect(d(999, true)).toBe(true)
    expect(d(1000, true)).toBe(false)
    expect(d(1999, false)).toBe(true)
    expect(d(2000, false)).toBe(false)
  })
  it('an AWP shot is heard across the map', () => {
    const { g, t, ct } = duel()
    ct.guns[3] = { ...(ct.guns[1] ?? (ct.guns[2] as never)), weaponId: 'awp' } as never
    ct.slot = 3
    ct.move.pos = at(t, 5000)
    botHear(g, [shot(ct)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })
})

const heardAt = (t: Player) => senseOf(t).heard as { pos: Vec3; tick: number; priority: number }
describe('placement error and short-term memory (OnAudibleEvent)', () => {
  it('the fix is off by up to 0.2 x distance on each axis', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 1000)
    let max = 0
    for (let s = 1; s <= 60; s++) {
      senseOf(t).heard = null
      botHear(g, [step(2)], new Rng(s))
      const p = (senseOf(t).heard as { pos: Vec3 }).pos
      const e = Math.max(Math.abs(p[0] - ct.move.pos[0]), Math.abs(p[1] - ct.move.pos[1]))
      expect(e).toBeLessThanOrEqual(200)
      max = Math.max(max, e)
    }
    expect(max).toBeGreaterThan(150)
  })
  it('within 3 s a lower priority noise never replaces a higher one', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 900)
    botHear(g, [shot(ct)], new Rng(1))
    const first = heardAt(t).pos
    ct.move.pos = at(t, 300) // a much closer footstep
    botHear(g, [step(2)], new Rng(2))
    expect(heardAt(t).pos).toEqual(first)
  })
  it('within 3 s an equal priority noise replaces only when closer than the old fix', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 600)
    botHear(g, [step(2)], new Rng(1))
    const first = heardAt(t).pos
    const oldD = Math.hypot(
      first[0] - t.move.pos[0],
      first[1] - t.move.pos[1],
      first[2] - t.move.pos[2],
    )
    ct.move.pos = at(t, oldD + 50) // farther than the old fix
    botHear(g, [step(2)], new Rng(2))
    expect(heardAt(t).pos).toEqual(first)
    ct.move.pos = at(t, 200) // closer
    botHear(g, [step(2)], new Rng(3))
    expect(heardAt(t).pos).not.toEqual(first)
  })
  it('within 3 s a higher priority noise still has to be closer than the old fix to replace it', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 300)
    botHear(g, [step(2)], new Rng(1))
    const first = heardAt(t).pos
    const oldD = Math.hypot(
      first[0] - t.move.pos[0],
      first[1] - t.move.pos[1],
      first[2] - t.move.pos[2],
    )
    ct.move.pos = at(t, oldD + 50) // a shot, higher priority but farther than the old fix
    botHear(g, [shot(ct)], new Rng(2))
    expect(heardAt(t).pos).toEqual(first)
    ct.move.pos = at(t, 100) // closer
    botHear(g, [shot(ct)], new Rng(3))
    expect(heardAt(t).pos).not.toEqual(first)
    expect(heardAt(t).priority).toBe(2)
  })
  it('after 3 s (300 ticks) anything replaces the old noise: 299 ticks does not, 300 does', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 300)
    botHear(g, [shot(ct)], new Rng(1))
    const first = heardAt(t).pos
    ct.move.pos = at(t, 900)
    g.tick += 299
    botHear(g, [step(2)], new Rng(2))
    expect(heardAt(t).pos).toEqual(first)
    g.tick += 1
    botHear(g, [step(2)], new Rng(3))
    expect(heardAt(t).pos).not.toEqual(first)
  })
  it('an equal priority noise at exactly the old distance does not replace it', () => {
    const { g, t, ct } = duel()
    run(ct)
    senseOf(t).heard = { pos: at(t, 500), tick: g.tick, priority: 0 }
    const first = heardAt(t).pos
    ct.move.pos = [t.move.pos[0], t.move.pos[1] + 500, t.move.pos[2]]
    botHear(g, [step(2)], new Rng(1))
    expect(heardAt(t).pos).toEqual(first)
  })
})

describe('review: footsteps after firing, error coefficient', () => {
  it('no footstep event for 4 s after the player fired: 399 and 400 ticks are silent, 401 is heard', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 500)
    const heard = (since: number) => {
      senseOf(t).heard = null
      const gun = ct.guns[ct.slot]
      if (!gun) throw new Error('no gun')
      gun.lastShotTick = g.tick - since
      botHear(g, [step(2)], new Rng(1))
      return senseOf(t).heard !== null
    }
    expect(heard(399)).toBe(false)
    expect(heard(400)).toBe(false)
    expect(heard(401)).toBe(true)
  })
  it('the placement error is exactly 0.2 x distance: a rng at its extremes puts the fix 200u off at 1000u', () => {
    const { g, t, ct } = duel()
    run(ct)
    ct.move.pos = at(t, 1000)
    for (const pick of [(lo: number, _hi: number) => lo, (_lo: number, hi: number) => hi]) {
      senseOf(t).heard = null
      botHear(g, [step(2)], { range: pick } as unknown as Rng)
      const p = (senseOf(t).heard as { pos: Vec3 }).pos
      expect(Math.abs(p[0] - ct.move.pos[0])).toBeCloseTo(200, 6)
      expect(Math.abs(p[1] - ct.move.pos[1])).toBeCloseTo(200, 6)
    }
  })
})
