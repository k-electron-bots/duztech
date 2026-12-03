import { describe, expect, it } from 'vitest'
import { Game, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { newGun } from '../src/gun'

const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step() // spawns both (respawnTick = 0 tick)
  return { g, a, b }
}
const aimAt = (g: Game, from: number, to: number): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] - e[1]
  const dz = t.move.pos[2] + 64 - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}

describe('game seam', () => {
  it('spawns Red (T) east with a glock and Blue (CT) west with a USP, each facing the arena (reference layout)', () => {
    const { a, b } = mk()
    expect(a.alive && b.alive).toBe(true)
    // Red (T): info_player_deathmatch spawns, east side (mean x -1085), facing west
    expect(a.move.pos[0]).toBeGreaterThan(-1200)
    expect(a.move.yaw).toBe(180)
    // Blue (CT): info_player_start spawns, west side (mean x -2304), facing east
    expect(b.move.pos[0]).toBeLessThan(-2200)
    expect(b.move.yaw).toBe(0)
    expect([a.health, a.armor, a.guns[2]?.weaponId, b.guns[2]?.weaponId]).toEqual([
      100,
      100,
      'glock18',
      'usp',
    ])
    expect(a.guns[3]?.weaponId).toBe('knife')
    expect(b.guns[3]?.weaponId).toBe('knife')
  })

  it('kills an enemy with sustained point-blank deagle fire and awards the frag, then respawns them', () => {
    const { g, a, b } = mk()
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1450, -500, -64]
    a.guns[2] = newGun('deagle')
    b.armor = 0
    const kills: string[] = []
    for (let i = 0; i < 700 && b.alive; i++) {
      const aim = aimAt(g, 1, 2)
      a.input = { ...a.input, fire: i % 2 === 0, cmd: { ...a.input.cmd, ...aim } }
      for (const e of g.step()) if (e.t === 'kill') kills.push(`${e.killer}>${e.victim}`)
    }
    expect(b.alive).toBe(false)
    expect(kills).toEqual(['1>2'])
    expect(a.kills).toBe(1)
    expect(g.score.T).toBe(1)
    for (let i = 0; i < 400; i++) g.step()
    expect(b.alive).toBe(true)
    expect(b.health).toBe(100)
  })

  it('does not hurt teammates', () => {
    const g = new Game(map, 9)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'T')
    g.step()
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1450, -500, -64]
    for (let i = 0; i < 200; i++) {
      a.input = { ...a.input, fire: i % 2 === 0, cmd: { ...a.input.cmd, ...aimAt(g, 1, 2) } }
      g.step()
    }
    expect(b.health).toBe(100)
  })

  it('walking onto an armoury pickup equips it, and it respawns after 20 s', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(a.slot).toBe(1)
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(false)
    for (let i = 0; i < 20 * 100 + 2; i++) g.step()
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(true)
  })

  it('ends the match at the frag limit', () => {
    const g = new Game(map, 3, {
      fragLimit: 1,
      respawnSeconds: 1,
      timeLimitSeconds: 600,
      pickupRespawnSeconds: 20,
    })
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1470, -500, -64]
    a.guns[2] = newGun('deagle')
    let over = ''
    for (let i = 0; i < 600 && !over; i++) {
      a.input = { ...a.input, fire: i % 2 === 0, cmd: { ...a.input.cmd, ...aimAt(g, 1, 2) } }
      for (const e of g.step()) if (e.t === 'matchOver') over = e.winner
    }
    expect(over).toBe('T')
  })
})
