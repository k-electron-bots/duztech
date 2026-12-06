import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type PlayerInput } from '../src/game'
import { deployGun, isReloading, newGun, shotgunIdle, startReload } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Row 1.158 through the real Game: per-pellet damage, empty magazine after the last round, and the
// weapon-switch path. Source: wpn_m3.cpp, DefaultShotgunReload, CBasePlayerWeapon::Holster/DefaultDeploy.
const FLOOR = -64
const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  a.guns[1] = newGun('m3')
  a.slot = 1
  deployGun(a.guns[1], g.tick)
  a.move.pos = [-2350, -416, FLOOR]
  b.move.pos = [-2300, -416, FLOOR]
  a.health = 100000
  b.armor = 0
  b.health = 100000
  return { g, a, b }
}
const set = (g: Game, id: number, over: Partial<PlayerInput>) => {
  const p = g.players.get(id)
  if (!p) throw new Error('x')
  p.input = { ...p.input, ...over }
}
const aim = (g: Game, zoff = 40) => {
  const a = g.players.get(1)
  const b = g.players.get(2)
  if (!a || !b) throw new Error('x')
  const e = g.eyePos(a)
  const dx = b.move.pos[0] - e[0]
  const dy = b.move.pos[1] - e[1]
  const dz = b.move.pos[2] + zoff - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}
describe('shotguns through Game (1.158)', () => {
  it('per-pellet damage: each pellet deals int((1 - d/3000) x 20) (chest 19, stomach 23), not the old 26', () => {
    const { g, b } = mk()
    for (let i = 0; i < 80; i++) g.step() // deploy over
    const hp = b.health
    const a = g.players.get(1)
    if (!a) throw new Error('x')
    a.input = { ...a.input, fire: true, firePresses: 1, cmd: { ...a.input.cmd, ...aim(g) } }
    const ev = g.step()
    const hits = ev.filter((e): e is Extract<GameEvent, { t: 'hit' }> => e.t === 'hit')
    expect(hits).toHaveLength(9)
    // int((1 - 50/3000) x 20) = 19 on the chest; the stomach multiplier lifts it to 23.
    // The old 26 would read 25 / 31.
    for (const h of hits) expect(h.dmg).toBe(h.group === 'chest' ? 19 : 23)
    expect(hp - b.health).toBe(hits.reduce((n, h) => n + h.dmg, 0))
  })

  it('last round fired: the magazine is empty, a held trigger only clicks, a released trigger starts the shell reload', () => {
    const { g, a } = mk()
    const gun = a.guns[1]
    if (!gun) throw new Error('no gun')
    gun.ammo = 1
    for (let i = 0; i < 80; i++) g.step()
    set(g, 1, { fire: true, firePresses: 1, cmd: { ...a.input.cmd, ...aim(g) } })
    g.step()
    expect(gun.ammo).toBe(0)
    expect(gun.shellState).toBe(0) // the shot cancelled any reload; last-round idle timer is already past
    // trigger still held through the cycle and past it: dry click, never a reload
    for (let i = 0; i < 120; i++) {
      set(g, 1, { fire: true, firePresses: 0 })
      g.step()
    }
    expect(isReloading(gun)).toBe(false)
    set(g, 1, { fire: false, firePresses: 0 })
    g.step()
    expect(gun.shellState).toBe(1) // released: the auto reload begins (start delay 0.55 s)
    for (let i = 0; i < 700; i++) g.step()
    expect(gun.ammo).toBe(8)
    expect(gun.shellState).toBe(0)
  })

  it('switching away mid-reload keeps the shell state as the stock build does, and the reload resumes after the redeploy', () => {
    const { g, a } = mk()
    const gun = a.guns[1]
    if (!gun) throw new Error('no gun')
    gun.ammo = 2
    for (let i = 0; i < 80; i++) g.step()
    expect(startReload(gun, g.tick)).toBe(true)
    expect(gun.shellState).toBe(1)
    set(g, 1, { slot: 3 }) // knife
    g.step()
    set(g, 1, { slot: 0 })
    expect(a.slot).toBe(3)
    expect(gun.shellState).toBe(1) // Holster resets it only under REGAMEDLL_FIXES
    for (let i = 0; i < 100; i++) g.step()
    set(g, 1, { slot: 1 })
    g.step()
    set(g, 1, { slot: 0 })
    expect(a.slot).toBe(1)
    expect(isReloading(gun)).toBe(true)
    // DefaultDeploy writes an already-past idle time: the shell cycle carries on once the deploy gate ends.
    // Oracle cadence (1.201): the last shell lands ~430 ticks after the reload start and the pump follows
    // one per-shell wait later, so give the cycle 600 steps.
    for (let i = 0; i < 600; i++) g.step()
    expect(gun.ammo).toBe(8)
    expect(gun.shellState).toBe(0)
  })

  it('the idle step respects the deploy gate', () => {
    const g = newGun('m3')
    g.ammo = 0
    startReload(g, 100)
    deployGun(g, 101)
    for (let t = 102; t < 101 + 75; t++) shotgunIdle(g, t)
    expect(g.shellState).toBe(1)
    expect(g.ammo).toBe(0)
  })

  it('the idle pump waits for the deploy gate, and deploy clears a pending idle time', () => {
    const g = newGun('m3')
    g.shellState = 1 // full magazine: the next idle step pumps
    g.shellIdleTick = 50
    deployGun(g, 100)
    expect(g.shellIdleTick).toBe(0) // DefaultDeploy wrote an absolute, already-past idle time
    g.shellIdleTick = 50
    for (let t = 101; t < 100 + 75; t++) shotgunIdle(g, t)
    expect(g.shellState).toBe(1)
    shotgunIdle(g, 100 + 75)
    expect(g.shellState).toBe(0)
    const h = newGun('m3')
    h.shellState = 1
    h.shellIdleTick = 5000
    deployGun(h, 200)
    expect(h.shellIdleTick).toBe(0)
  })

  // Game wiring of the linear buckshot falloff (cbase.cpp:1117-1120): chest pellets at long range read
  // int((1 - eye-to-hit/3000) x 20); the old 0.7^(d/500) curve gave 6 at 1500 u and 4 at 2000 u.
  it.each([
    [800, 14],
    [1500, 10],
    [2000, 6],
  ])('chest pellets at %i u deal %i', (dist, want) => {
    const { g, a, b } = mk()
    a.move.pos = [-3050, 500, FLOOR]
    b.move.pos = [-3050 + dist, 500, FLOOR]
    for (let i = 0; i < 80; i++) g.step()
    const hp = b.health
    // Nine pellets spread over +-100 u at this range: fire until some land (cycle 88 ticks; the magazine is refilled each time).
    const hits: Extract<GameEvent, { t: 'hit' }>[] = []
    for (let shot = 0; shot < 40 && !hits.some((h) => h.group === 'chest'); shot++) {
      if (a.guns[1]) a.guns[1].ammo = 8
      a.input = { ...a.input, fire: true, firePresses: 1, cmd: { ...a.input.cmd, ...aim(g, 52) } } // calibrated 12-05: aim at the chest band (z 47..57.76); centreline pellets meet the provisional arm rear reach first
      for (const e of g.step()) if (e.t === 'hit') hits.push(e)
      a.input = { ...a.input, fire: false, firePresses: 0 }
      for (let i = 0; i < 90; i++) g.step()
    }
    const chest = hits.filter((h) => h.group === 'chest')
    expect(chest.length).toBeGreaterThan(0)
    for (const h of chest) expect(h.dmg).toBe(want)
    expect(hp - b.health).toBe(hits.reduce((n, h) => n + h.dmg, 0))
  })
})
