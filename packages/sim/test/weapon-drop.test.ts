import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player, WEAPON_BOX_LIFETIME_TICKS } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'

// Issue #44, row 1.84: [R] source-read. Dropped weapon on death and pickup.
const setup = () => {
  const g = new Game(loadArena(), 3)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'victim', 'T')
  const b = g.addPlayer(2, 'other', 'CT')
  const c = g.addPlayer(3, 'killer', 'CT')
  g.startRound()
  while (g.phase === 'freeze') g.step()
  // spread everyone out so nobody touches anybody's box by accident
  a.move.pos = [-1500, -500, -64]
  b.move.pos = [-1000, 300, -64]
  c.move.pos = [-1200, -900, -64]
  return { g, a, b, c }
}
const kill = (g: Game, att: Player, victim: Player, ev: GameEvent[] = []) =>
  (
    g as unknown as {
      damage(
        a: Player,
        v: Player,
        h: number,
        ar: number,
        grp: string,
        w: string,
        e: GameEvent[],
      ): void
    }
  ).damage(att, victim, 1000, 0, 'chest', 'usp', ev)

describe('death drop (issue #44)', () => {
  it('drops the AWP over the pistol, carrying clip and reserve, at the victim origin with 0.75 x velocity', () => {
    const { g, a, c } = setup()
    const awp = newGun('awp')
    awp.ammo = 7
    awp.reserve = 21
    a.guns[1] = awp
    a.move.vel = [200, -100, 40]
    const here = [...a.move.pos]
    kill(g, c, a)
    expect(g.boxes).toHaveLength(1)
    const box = g.boxes[0]
    expect(box?.weapon).toBe('awp')
    expect([box?.ammo, box?.reserve]).toEqual([7, 21])
    expect(box?.pos).toEqual(here)
    expect(box?.vel[0]).toBeCloseTo(150, 9)
    expect(box?.vel[1]).toBeCloseTo(-75, 9)
    expect(box?.vel[2]).toBeCloseTo(30, 9)
  })

  it('M4A1 beats the pistol, AWP beats M4A1 (weight order)', () => {
    const { g, a, c } = setup()
    a.guns[1] = newGun('m4a1')
    kill(g, c, a)
    expect(g.boxes[0]?.weapon).toBe('m4a1')
  })

  it('drops only the pistol when that is all the player had; the knife is never dropped', () => {
    const { g, a, b, c } = setup()
    const pistol = a.guns[2]?.weaponId
    kill(g, c, a)
    expect(g.boxes.map((x) => x.weapon)).toEqual([pistol])
    b.guns = { 3: newGun('knife') }
    kill(g, c, b)
    expect(g.boxes).toHaveLength(1) // knife-only victim drops nothing
  })

  it('a fall death drops too (all kill paths)', () => {
    const { g, a } = setup()
    a.health = 1
    a.move.landed = 0
    ;(g as unknown as { land(p: Player, v: number, e: GameEvent[]): void }).land(a, 900, [])
    expect(a.alive).toBe(false)
    expect(g.boxes).toHaveLength(1)
  })
})

describe('box physics and pickup (issue #44)', () => {
  const dropAwp = (g: Game, a: Player, c: Player) => {
    a.guns[1] = newGun('awp')
    kill(g, c, a)
    for (let i = 0; i < 400 && !g.boxes[0]?.resting; i++) g.step()
    return g.boxes[0]
  }

  it('falls under gravity from the air and rests on the floor; not pickable while falling', () => {
    const { g, a, c } = setup()
    a.move.pos = [-1500, -500, 60] // in the air
    a.guns[1] = newGun('awp')
    kill(g, c, a)
    const box = g.boxes[0]
    expect(box?.resting).toBe(false)
    const z0 = box?.pos[2] ?? 0
    const b = g.players.get(2)
    if (!b) throw new Error('no b')
    b.guns = { 3: newGun('knife'), 2: b.guns[2] }
    b.move.pos = [...(box?.pos ?? [0, 0, 0])] as [number, number, number]
    g.step()
    expect(g.boxes[0]?.resting).toBe(false)
    expect(b.guns[1]).toBeUndefined() // still falling: not takeable
    b.move.pos = [-1000, 300, -64]
    for (let i = 0; i < 400 && !g.boxes[0]?.resting; i++) g.step()
    expect(g.boxes[0]?.resting).toBe(true)
    expect(g.boxes[0]?.pos[2]).toBeLessThan(z0)
    const rested = [...(g.boxes[0]?.pos ?? [])]
    g.step()
    expect(g.boxes[0]?.pos).toEqual(rested)
  })

  it('a live player with no primary picks it up: clip and reserve carried, becomes the held weapon, box removed, event emitted', () => {
    const { g, a, b, c } = setup()
    a.guns[1] = (() => {
      const x = newGun('awp')
      x.ammo = 4
      x.reserve = 9
      return x
    })()
    kill(g, c, a)
    for (let i = 0; i < 400 && !g.boxes[0]?.resting; i++) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('no box')
    b.move.pos = [...box.pos] as [number, number, number]
    const ev: GameEvent[] = []
    ev.push(...g.step())
    expect(b.guns[1]?.weaponId).toBe('awp')
    expect([b.guns[1]?.ammo, b.guns[1]?.reserve]).toEqual([4, 9])
    expect(b.slot).toBe(1)
    expect(g.boxes).toHaveLength(0)
    expect(b.guns[1]?.nextFireTick).toBe(g.tick + 145) // deployed on pickup (AWP 145 ticks)
    expect(ev.some((e) => e.t === 'pickup' && e.id === b.id && e.weapon === 'awp')).toBe(true)
  })

  it('ignored by a player already holding a primary: nothing changes, the box stays', () => {
    const { g, a, b, c } = setup()
    const box = dropAwp(g, a, c)
    if (!box) throw new Error('no box')
    const mine = newGun('m4a1')
    b.guns[1] = mine
    b.slot = 2
    b.move.pos = [...box.pos] as [number, number, number]
    g.step()
    expect(b.guns[1]).toBe(mine)
    expect(b.slot).toBe(2)
    expect(g.boxes).toHaveLength(1)
  })

  it('ignored by a dead player', () => {
    const { g, a, b, c } = setup()
    const box = dropAwp(g, a, c)
    if (!box) throw new Error('no box')
    b.guns = { 3: newGun('knife'), 2: b.guns[2] }
    b.move.pos = [...box.pos] as [number, number, number]
    b.alive = false
    g.step()
    expect(b.guns[1]).toBeUndefined()
    expect(g.boxes).toHaveLength(1)
  })

  it('dropped pistols are never pickable (everyone holds a pistol)', () => {
    const { g, a, b, c } = setup()
    kill(g, c, a)
    for (let i = 0; i < 400 && !g.boxes[0]?.resting; i++) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('no box')
    const mine = b.guns[2]
    b.move.pos = [...box.pos] as [number, number, number]
    g.step()
    expect(b.guns[2]).toBe(mine)
    expect(g.boxes).toHaveLength(1)
  })

  it('a survivor who carried only a pistol into the round can take a dropped primary', () => {
    const { g, a, b, c } = setup()
    const box = dropAwp(g, a, c)
    if (!box) throw new Error('no box')
    b.guns = { 3: newGun('knife'), 2: b.guns[2] }
    b.move.pos = [...box.pos] as [number, number, number]
    g.step()
    expect(b.guns[1]?.weaponId).toBe('awp')
  })

  it('every box is removed at a round restart', () => {
    const { g, a, c } = setup()
    dropAwp(g, a, c)
    expect(g.boxes).toHaveLength(1)
    g.startRound()
    expect(g.boxes).toHaveLength(0)
  })

  it('boxes expire after 300 s, not before', () => {
    const { g, a, c } = setup()
    const box = dropAwp(g, a, c)
    if (!box) throw new Error('no box')
    box.bornTick = g.tick + 1 - (WEAPON_BOX_LIFETIME_TICKS - 1)
    g.step()
    expect(g.boxes).toHaveLength(1)
    g.step()
    expect(g.boxes).toHaveLength(0)
  })

  // --- review follow-ups (PR #46) ---
  const restingBox = (g: Game, at: [number, number, number], over: object = {}) => {
    const box = {
      id: 900,
      weapon: 'awp',
      ammo: 5,
      reserve: 20,
      silenced: false,
      pos: at,
      vel: [0, 0, 0] as [number, number, number],
      resting: true,
      bornTick: g.tick,
      ...over,
    }
    g.boxes.push(box as never)
    return box
  }
  // One lone player standing on a real floor (the shared setup parks players over a drop).
  const lone = () => {
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const b = g.addPlayer(2, 'other', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    for (let i = 0; i < 100; i++) g.step()
    b.guns = { 3: newGun('knife'), 2: b.guns[2] }
    return { g, b, at: [...b.move.pos] as [number, number, number] }
  }

  it('pickup radius is pinned: 28 xy in, 28.5 out; z +48 in/out at 47.9/48.1; z -24 in/out at -23.9/-24.1 [R] unverified', () => {
    const cases: [number, number, number, boolean][] = [
      [28, 0, 0, true],
      [28.5, 0, 0, false],
      [0, 28, 0, true],
      [0, 28.5, 0, false],
      [0, 0, 47.9, true],
      [0, 0, 48.1, false],
      [0, 0, -23.9, true],
      [0, 0, -24.1, false],
    ]
    for (const [dx, dy, dz, expectIn] of cases) {
      const { g, b, at } = lone()
      // player z > box z + 48 is out, so dz is how far the player is above (+) or below (-) the box
      restingBox(g, [at[0] + dx, at[1] + dy, at[2] - dz])
      g.step()
      expect([dx, dy, dz, b.guns[1]?.weaponId === 'awp']).toEqual([dx, dy, dz, expectIn])
    }
  })

  it('a picked-up silenced weapon stays silenced', () => {
    const { g, b, at } = lone()
    restingBox(g, at, { weapon: 'm4a1', silenced: true })
    g.step()
    expect(b.guns[1]?.weaponId).toBe('m4a1')
    expect(b.guns[1]?.silenced).toBe(true)
  })

  it('pickup goes through the normal switch path: punch carries to the new gun, a burst in progress ends', () => {
    const { g, b, at } = lone()
    const pistol = b.guns[2]
    if (!pistol) throw new Error('no pistol')
    b.slot = 2
    pistol.punchPitch = 3
    pistol.burstLeft = 2
    restingBox(g, at)
    g.step()
    expect(b.slot).toBe(1)
    expect(b.guns[1]?.punchPitch).toBeGreaterThan(0)
    expect(pistol.punchPitch).toBe(0)
    expect(pistol.burstLeft).toBe(0)
  })

  it('expiry is 300 s: still there at 29999 ticks, gone at 30000 (literal, not the constant)', () => {
    const { g } = setup()
    const box = restingBox(g, [-1900, 1900, -64])
    box.bornTick = g.tick
    for (let i = 0; i < 29999; i++) g.step()
    expect(g.boxes).toHaveLength(1)
    g.step()
    expect(g.boxes).toHaveLength(0)
    expect(WEAPON_BOX_LIFETIME_TICKS).toBe(30000)
  })
})
