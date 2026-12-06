import { describe, expect, it } from 'vitest'
import { audible } from '../src/botaudible'
import { botHear, senseOf } from '../src/botsense'
import { Game, type GameEvent, type Player } from '../src/game'
import { newGun, secondaryAttack, startReload, tickGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import type { Vec3 } from '../src/vec'

// Row 1.193 [R]. Source: game_shared/bot/bot_util.cpp:746-752 IsGameEventAudible puts reloaded, zoomed, fired on empty and
// landed-from-height at range 1100, low priority, non-hostile. Raised at: player.cpp:2756 (reload START, SetAnimation
// PLAYER_RELOAD), player.cpp:5431 (fall damage dealt), wpn_*.cpp SecondaryAttack (zoom, awp scout g3sg1 sg550), wpn_*.cpp
// PrimaryAttack empty clip (every gun). sg552 and aug raise zoom under REGAMEDLL_FIXES, which the oracle builds with (Karim 12-04): ported.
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

describe('audibility table, quiet events', () => {
  it('reload, dry fire, zoom and landing: 1100, low priority', () => {
    for (const t of ['reload', 'dry', 'zoom', 'land'] as const)
      expect(audible({ t })).toEqual({ range: 1100, priority: 0 })
  })
})

describe('botHear on quiet events', () => {
  const ev = (t: string, id: number, extra: object = {}) =>
    ({ t, id, ...extra }) as unknown as GameEvent
  const cases: [string, (id: number) => GameEvent][] = [
    ['reload', (id) => ev('reload', id)],
    ['dry', (id) => ev('dry', id)],
    ['zoom', (id) => ev('zoom', id)],
    ['fall', (id) => ev('fall', id, { dmg: 10, velocity: 600, killed: false })],
  ]
  for (const [name, mk] of cases) {
    it(`${name}: heard at 1099, not at 1100, even standing still`, () => {
      const { g, t, ct } = duel()
      ct.move.vel = [0, 0, 0]
      ct.move.pos = at(t, 1099)
      botHear(g, [mk(2)], new Rng(1))
      expect(senseOf(t).heard).not.toBeNull()
      expect(senseOf(t).heard?.priority).toBe(0)
      senseOf(t).heard = null
      ct.move.pos = at(t, 1100)
      botHear(g, [mk(2)], new Rng(1))
      expect(senseOf(t).heard).toBeNull()
    })
    it(`${name}: a teammate's is ignored`, () => {
      const { g, t } = duel()
      const mate = g.addPlayer(3, 't2', 'T', true)
      g.step()
      mate.move.pos = at(t, 200)
      botHear(g, [mk(3)], new Rng(1))
      expect(senseOf(t).heard).toBeNull()
    })
  }
  it('a landing that kills the faller is still heard (the event follows TakeDamage)', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 300)
    ct.alive = false
    botHear(g, [ev('fall', 2, { dmg: 99, velocity: 900, killed: true })], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })
})

describe('where the events come from', () => {
  it('reload start raises the event once, at start, not at completion', () => {
    const g = newGun('m4a1')
    g.ammo = 10
    expect(startReload(g, 100)).toBe(true)
    expect(g.reloadStartTick).toBe(100)
    for (let t = 101; t < 100 + 400; t++) tickGun(g, t)
    expect(g.reloadStartTick).toBe(100)
  })
  it('a refused reload start raises nothing', () => {
    const g = newGun('m4a1')
    expect(startReload(g, 100)).toBe(false) // full clip
    expect(g.reloadStartTick).toBe(-1)
  })
  it('a shotgun raises it on the first step only, not on each shell', () => {
    const g = newGun('m3')
    g.ammo = 2
    startReload(g, 100)
    expect(g.reloadStartTick).toBe(100)
    startReload(g, 500)
    expect(g.reloadStartTick).toBe(100)
  })
  it('zoom raises the event per toggle for awp scout g3sg1 sg550 (sg552 and aug below), none while gated', () => {
    for (const id of ['awp', 'scout', 'g3sg1', 'sg550']) {
      const g = newGun(id)
      secondaryAttack(g, 1000)
      expect(g.zoomEventTick, id).toBe(1000)
      secondaryAttack(g, 1001) // inside the 0.3 s cooldown
      expect(g.zoomEventTick, id).toBe(1000)
      secondaryAttack(g, 1100)
      expect(g.zoomEventTick, id).toBe(1100)
    }
  })
  it('sg552 and aug raise it too (REGAMEDLL_FIXES, which the oracle builds with), a silencer or burst toggle does not', () => {
    for (const id of ['sg552', 'aug']) {
      const g = newGun(id)
      secondaryAttack(g, 1000)
      expect(g.zoomEventTick, id).toBe(1000)
    }
    for (const id of ['m4a1', 'glock18']) {
      const g = newGun(id)
      secondaryAttack(g, 1000)
      expect(g.zoomEventTick, id).toBe(-1)
    }
  })
  it('a landing is heard only when it dealt at least 1 damage (REGAMEDLL_FIXES: flFallDamage >= 1, player.cpp:5416)', () => {
    const { g, t, ct } = duel()
    ct.move.pos = at(t, 300)
    const fall = (dmg: number) =>
      ({ t: 'fall', id: 2, dmg, velocity: 600, killed: false }) as unknown as GameEvent
    botHear(g, [fall(0.99)], new Rng(1))
    expect(senseOf(t).heard).toBeNull()
    botHear(g, [fall(1)], new Rng(1))
    expect(senseOf(t).heard).not.toBeNull()
  })
  it('the game emits reload and zoom events', () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'T')
    for (let i = 0; i < 200; i++) g.step()
    const gun = p.guns[p.slot]
    if (!gun) throw new Error('no gun')
    gun.ammo = 3
    p.input = { ...p.input, reload: true }
    const seen: string[] = []
    for (let i = 0; i < 5; i++) for (const e of g.step()) seen.push(e.t)
    expect(seen.filter((x) => x === 'reload')).toHaveLength(1)
  })
})
