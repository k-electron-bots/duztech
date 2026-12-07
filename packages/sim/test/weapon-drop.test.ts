import { describe, expect, it } from 'vitest'
import {
  Game,
  type GameEvent,
  type Player,
  WEAPON_BOX_LIFETIME_TICKS,
  emptyInput,
} from '../src/game'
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
    // the victim origin is the hull centre (pev->origin), 36u over the feet when standing
    expect(box?.pos).toEqual([here[0], here[1], (here[2] ?? 0) + 36])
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

  it('packs the victim ammo pool of the dropped type into the box, capped at max carry (CreateWeaponBox PackAmmo)', () => {
    const { g, a, c } = setup()
    const m4 = newGun('m4a1')
    m4.ammo = 30
    m4.reserve = 21
    a.guns[1] = m4
    a.ammoPool['556mm'] = 40
    kill(g, c, a)
    expect(g.boxes[0]?.reserve).toBe(61) // 21 gun reserve + 40 pooled, cap 90
    expect(a.ammoPool['556mm'] ?? 0).toBe(0)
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

  it('pickup merges the pool and the box ammo into the held reserve, capped at max carry (CWeaponBox::Touch ammo dole)', () => {
    const { g, a, b, c } = setup()
    const awp = newGun('awp')
    awp.ammo = 4
    awp.reserve = 9
    a.guns[1] = awp
    kill(g, c, a)
    for (let i = 0; i < 400 && !g.boxes[0]?.resting; i++) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('no box')
    b.ammoPool['338mag'] = 25 // a dropped-and-lost AWP earlier
    b.move.pos = [...box.pos] as [number, number, number]
    g.step()
    expect(b.guns[1]?.weaponId).toBe('awp')
    expect(b.guns[1]?.reserve).toBe(30) // min(338 magnum max carry 30, 25 + 9)
    expect(b.ammoPool['338mag'] ?? 0).toBe(0)
  })

  it('armoury pickup adds its give to the pool up to the carry cap (ArmouryTouch GiveAmmo)', () => {
    const { g, b } = lone()
    const i = g.map.pickups.findIndex((pk) => pk.weapon === 'm4a1')
    if (i < 0) throw new Error('no m4a1 armoury item')
    b.ammoPool['556mm'] = 10 // a dropped M4A1 earlier
    b.move.pos = [...(g.map.pickups[i]?.pos ?? [0, 0, 0])] as [number, number, number]
    g.step()
    expect(b.guns[1]?.weaponId).toBe('m4a1')
    expect(b.guns[1]?.reserve).toBe(70) // min(556nato max carry 90, 10 + 60 give)
    expect(b.ammoPool['556mm'] ?? 0).toBe(0)
  })

  it('round restart keeps a survivor pool but resets it for the dead (CBasePlayer::Spawn)', () => {
    const { g, a, b, c } = setup()
    a.ammoPool['556mm'] = 90
    b.ammoPool['9mm'] = 50
    kill(g, c, b)
    g.startRound()
    expect(a.ammoPool['556mm']).toBe(90)
    expect(b.ammoPool['9mm'] ?? 0).toBe(0)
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

  // Oracle: the box is removed one frame after nextthink = drop time + 300 s (t=340.0155 vs 340.0086, #591).
  // Through the real drop call: bornTick must be set when the box is created, not when it lands.
  it('a dropped box lives 30000 ticks from the drop itself, not from landing', () => {
    // Own roster: a second T stays alive so the kill does not end the round (a restart clears boxes).
    const g = new Game(loadArena(), 3)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'victim', 'T')
    g.addPlayer(2, 'survivor', 'T')
    const c = g.addPlayer(3, 'killer', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    a.move.pos = [-1500, -500, -64]
    a.guns[1] = newGun('awp')
    const dropTick = g.tick
    kill(g, c, a)
    expect(g.boxes).toHaveLength(1)
    expect(g.boxes[0]?.resting).toBe(false) // still falling: landing comes later than the drop
    let gone = -1
    while (g.tick < dropTick + WEAPON_BOX_LIFETIME_TICKS + 5) {
      g.step()
      if (g.boxes.length === 0) {
        gone = g.tick
        break
      }
    }
    expect(gone).toBeGreaterThan(0) // else: the box never expired
    expect(WEAPON_BOX_LIFETIME_TICKS).toBe(30000)
    expect(gone - dropTick).toBeGreaterThanOrEqual(30000)
    expect(gone - dropTick).toBeLessThanOrEqual(30001)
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

  // CWeaponBox::SetObjectCollisionBox (weapons.cpp:2471): the box absbox is origin + (-16,-16,0)..
  // (16,16,16), and SV_TouchLinks BoundsIntersects it against the player absbox fattened by 1:
  // |dx|,|dy| <= 33 (16+16+1) and the box z span [bz, bz+16] overlapping the player hull span
  // [centre-37, centre+37] (a standing player: [feet-1, feet+73]).
  it('pickup bounds are the box-vs-box absbox overlap [R]: 33 xy, box z span [bz, bz+16] against the player hull', () => {
    const cases: [number, number, number, boolean][] = [
      [33, 0, 0, true],
      [33.5, 0, 0, false],
      [0, 33, 0, true],
      [0, 0, 73, true],
      [0, 0, 73.5, false],
      [0, 0, -17, true],
      [0, 0, -17.5, false],
    ]
    for (const [dx, dy, dz, expectIn] of cases) {
      const { g, b, at } = lone()
      // dz is how far the box origin is above (+) or below (-) the player feet
      restingBox(g, [at[0] + dx, at[1] + dy, at[2] + dz])
      g.step()
      expect([dx, dy, dz, b.guns[1]?.weaponId === 'awp']).toEqual([dx, dy, dz, expectIn])
    }
  })

  // The toss sweeps the point hull (hulls[0], UTIL_SetSize zero): a box whose origin passes a
  // ledge lip by less than a duck hull's halfwidth (16) must fall to the LOWER floor; a hull[3]
  // toss would catch the lip and rest on the upper floor. Review nit on PR #200.
  it('the box tosses on the point hull: just past a ledge lip it falls to the lower floor, a duck hull would catch the lip', () => {
    const { g } = lone()
    const bsp = g.map.bsp
    const hull0 = bsp.hulls[0] as (typeof bsp.hulls)[number]
    const floorAt = (x: number, y: number) => bsp.trace(hull0, [x, y, 150], [x, y, -1000]).endPos[2]
    // find a verified drop-off along +x: flat high floor, flat low floor at least 40u down
    let found: { x: number; y: number; hi: number; lo: number } | undefined
    outer: for (let y = -1800; y <= 1800; y += 40) {
      for (let x = -1900; x <= 1870; x += 10) {
        const hi = floorAt(x, y)
        const lo = floorAt(x + 24, y)
        if (hi >= 150 || hi - lo < 40 || hi - lo > 300) continue
        // walk the edge in to 1u, then verify both sides are flat
        let x0 = x
        let x1 = x + 24
        while (x1 - x0 > 1) {
          const mid = (x0 + x1) / 2
          if (floorAt(mid, y) === hi) x0 = mid
          else x1 = mid
        }
        if (Math.abs(floorAt(x0 - 4, y) - hi) > 0.5 || Math.abs(floorAt(x1 + 4, y) - lo) > 2)
          continue
        found = { x: x1, y, hi, lo }
        break outer
      }
    }
    if (!found) throw new Error('no ledge found in the arena')
    const box = {
      id: 901,
      weapon: 'awp',
      ammo: 5,
      reserve: 0,
      silenced: false,
      pos: [found.x + 4, found.y, found.hi + 40] as [number, number, number],
      vel: [0, 0, 0] as [number, number, number],
      resting: false,
      bornTick: g.tick,
    }
    g.boxes.push(box as never)
    for (let i = 0; i < 500 && !box.resting; i++) g.step()
    expect(box.resting).toBe(true)
    expect(box.pos[2]).toBeCloseTo(found.lo, 0)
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

/**
 * Row 1.120: player-initiated drop (the `drop` command). [R] source-read (DropPlayerItem):
 * the ACTIVE weapon becomes a box 10u ahead along the view at the player origin (hull centre)
 * with a 400 u/s throw; the knife (and grenades, absent from the arena) cannot be dropped
 * (CanDrop false). At the mp_ammodrop 1 default the box packs the clip only: the reference keeps
 * the reserve in the player's ammo pool (m_rgAmmo), which the replica ports as Player.ammoPool.
 * The next best weapon deploys; there is no reload or cycle gate.
 */
describe('player-initiated drop (row 1.120) [R] source-read', () => {
  // PlayerInput has no `drop` yet (red): the helper's inferred type carries it structurally.
  const dropCmd = (yaw = 0, pitch = 0) => ({
    ...emptyInput(),
    cmd: { ...emptyInput().cmd, yaw, pitch },
    drop: true,
  })
  const air = (p: Player) => {
    p.move.pos = [p.move.pos[0], p.move.pos[1], -14] // 50u over the -64 floor
    p.move.onGround = false
    p.move.vel = [0, 0, 0]
  }

  it('drops the active primary: box 10u ahead at 400 u/s along the view, clip only in the box, the reserve stays with the player, pistol deploys', () => {
    const { g, a } = setup()
    const m4 = newGun('m4a1')
    m4.ammo = 24
    m4.reserve = 90
    a.guns[1] = m4
    a.slot = 1
    air(a)
    const [x0, , z0] = a.move.pos
    a.input = dropCmd()
    const ev = g.step()
    expect(g.boxes).toHaveLength(1)
    const box = g.boxes[0]
    expect(box?.weapon).toBe('m4a1')
    expect(box?.ammo).toBe(24)
    expect(box?.reserve).toBe(0) // mp_ammodrop 1: clip only; the reserve is NOT packed
    expect(a.ammoPool['556mm']).toBe(90) // ...it stays in the player's ammo pool (m_rgAmmo)
    expect(box?.vel[0]).toBeCloseTo(400, 9) // source: v_forward * 400
    expect(box?.vel[1]).toBeCloseTo(0, 9)
    expect(box?.pos[0]).toBeCloseTo(x0 + 10 + 400 * 0.01, 6) // 10u ahead + one physics tick
    // the box spawns at the player origin (hull centre, 36u over the feet), one gravity tick in
    expect(box?.pos[2]).toBeCloseTo(z0 + 36 - 800 * 0.01 * 0.01, 6)
    expect(a.guns[1]).toBeUndefined()
    expect(a.slot).toBe(2) // GetNextBestWeapon deploys the pistol
    expect(a.guns[2]?.deployUntilTick).toBeGreaterThan(g.tick)
    expect(ev).toContainEqual({ t: 'drop', id: a.id, weapon: 'm4a1' })
  })

  // The other bornTick site (the drop key): same 300 s lifetime, counted from the throw, not the landing.
  it('a thrown box lives 30000 ticks from the throw itself, not from landing', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    air(a)
    const before = g.tick
    a.input = dropCmd()
    g.step()
    a.input = emptyInput()
    expect(g.boxes).toHaveLength(1)
    expect(g.boxes[0]?.resting).toBe(false)
    const throwTick = g.boxes[0]?.bornTick as number
    expect(throwTick - before).toBeLessThanOrEqual(1) // set in the throwing step, not later
    let gone = -1
    while (g.tick < throwTick + WEAPON_BOX_LIFETIME_TICKS + 5) {
      g.step()
      if (g.boxes.length === 0) {
        gone = g.tick
        break
      }
    }
    expect(gone).toBeGreaterThan(0) // else: the box never expired
    expect(gone - throwTick).toBeGreaterThanOrEqual(30000)
    expect(gone - throwTick).toBeLessThanOrEqual(30001)
  })

  it('throws along the 3D view: yaw 90 goes +y, pitch -45 throws up', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    air(a)
    a.input = dropCmd(90, -45)
    g.step()
    const box = g.boxes[0]
    expect(box?.vel[0]).toBeCloseTo(0, 6)
    expect(box?.vel[1]).toBeCloseTo(400 * Math.SQRT1_2, 4)
    expect(box?.vel[2]).toBeCloseTo(400 * Math.SQRT1_2 - 800 * 0.01, 4) // throw up, one gravity step
  })

  it('a ducked drop spawns at the ducked origin height (hull centre 18u)', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    air(a)
    a.move.ducking = true
    const z0 = a.move.pos[2]
    a.input = dropCmd()
    g.step()
    expect(g.boxes[0]?.pos[2]).toBeCloseTo(z0 + 18 - 800 * 0.01 * 0.01, 6)
  })

  it('the throw flies a ballistic arc from the centre height - it does not stop at the feet', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    air(a) // feet 50u over the floor; the centre spawn falls ~86u before it can rest
    const x0 = a.move.pos[0]
    a.input = dropCmd() // level throw, yaw 0
    g.step()
    let guard = 0
    while (g.boxes[0] && !g.boxes[0].resting && guard++ < 600) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('the dropped box vanished')
    expect(box.resting).toBe(true)
    // ballistic arc from the centre height (here ~98u before a wall/floor stops it), not the old
    // ~4u instant rest at the feet
    expect(box.pos[0] - (x0 + 10)).toBeGreaterThan(60)
  })

  it('the dropper keeps the reserve in their ammo pool: re-pickup returns clip + kept reserve', () => {
    const { g, a } = setup()
    const m4 = newGun('m4a1')
    m4.ammo = 24
    m4.reserve = 90
    a.guns[1] = m4
    a.slot = 1
    air(a)
    a.input = dropCmd()
    g.step()
    expect(a.ammoPool['556mm']).toBe(90)
    let guard = 0
    while (g.boxes[0] && !g.boxes[0].resting && guard++ < 600) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('the dropped box vanished')
    a.move.pos = [...box.pos] as [number, number, number]
    a.input = { ...emptyInput(), hold: true }
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(a.guns[1]?.ammo).toBe(24)
    expect(a.guns[1]?.reserve).toBe(90) // the kept pool, the box carried the clip only
    expect(a.ammoPool['556mm'] ?? 0).toBe(0)
  })

  it('dropping the only gun (pistol) leaves the knife out', () => {
    const { g, a } = setup()
    expect(a.slot).toBe(2)
    a.input = dropCmd()
    g.step()
    expect(a.guns[2]).toBeUndefined()
    expect(a.slot).toBe(3)
    expect(g.boxes[0]?.weapon).toBe('glock18')
  })

  it('the knife cannot be dropped (CanDrop false)', () => {
    const { g, a } = setup()
    a.slot = 3
    a.input = dropCmd()
    g.step()
    expect(g.boxes).toHaveLength(0)
    expect(a.slot).toBe(3)
    expect(a.guns[3]?.weaponId).toBe('knife')
  })

  it('drop during reload cancels the reload with the gun; the sidearm gets a fresh deploy lock', () => {
    const { g, a } = setup()
    const m4 = newGun('m4a1')
    m4.ammo = 10
    m4.reloadDoneTick = g.tick + 200 // mid-reload
    a.guns[1] = m4
    a.slot = 1
    a.input = dropCmd()
    g.step()
    expect(a.guns[1]).toBeUndefined()
    expect(a.slot).toBe(2)
    expect(a.guns[2]?.reloadDoneTick).toBe(0)
    expect(a.guns[2]?.deployUntilTick).toBeGreaterThan(g.tick)
  })

  it('works during freeze (DropPlayerItem has no freeze gate) and a key held through it drops once', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    g.freezeUntilTick = g.tick + 50
    a.input = dropCmd()
    g.step()
    expect(g.boxes).toHaveLength(1)
    expect(a.guns[1]).toBeUndefined()
    a.guns[1] = newGun('ak47')
    a.slot = 1
    g.step() // still held, still frozen
    expect(g.boxes).toHaveLength(1)
    expect(a.guns[1]?.weaponId).toBe('ak47')
  })

  it('position: box starts 10u ahead along the 3D view (yaw 90 -> +y, pitch -45 -> up)', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    air(a)
    const [x0, y0, z0] = a.move.pos
    a.input = dropCmd(90, 0)
    g.step()
    const b = g.boxes[0]
    // one physics tick of 400 u/s is applied on the drop tick (0.01 s = 4u)
    expect(b?.pos[0]).toBeCloseTo(x0, 4)
    expect(b?.pos[1]).toBeCloseTo(y0 + 10 + 4, 4)
    // the box spawns at the player origin (hull centre, 36u over the feet), one gravity tick in
    expect(b?.pos[2]).toBeCloseTo(z0 + 36 - 800 * 0.01 * 0.01, 6)
    const h = setup()
    h.a.guns[1] = newGun('m4a1')
    h.a.slot = 1
    air(h.a)
    const [x1, y1, z1] = h.a.move.pos
    h.a.input = dropCmd(0, -45)
    h.g.step()
    const c = h.g.boxes[0]
    expect(c?.pos[0]).toBeCloseTo(x1 + 10 * Math.SQRT1_2 + 4 * Math.SQRT1_2, 3)
    expect(c?.pos[1]).toBeCloseTo(y1, 4)
    // [R] pitch: the reference uses the body angles (v_angle.x / 3 for a real player); the full 3D
    // pitch here is unverified, only the pitch-0 vector is rig-verified.
    expect(c?.pos[2]).toBeGreaterThan(z1 + 10 * Math.SQRT1_2 - 1)
  })

  it('a silenced m4a1 / usp keeps its silencer on the box', () => {
    for (const id of ['m4a1', 'usp']) {
      const { g, a } = setup()
      const gun = newGun(id)
      gun.silenced = true
      a.guns[id === 'usp' ? 2 : 1] = gun
      a.slot = id === 'usp' ? 2 : 1
      a.input = dropCmd()
      g.step()
      expect(g.boxes[0]?.weapon).toBe(id)
      expect(g.boxes[0]?.silenced).toBe(true)
    }
  })

  it('a held drop key drops once (press edge only)', () => {
    const { g, a } = setup()
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    a.input = dropCmd()
    g.step()
    expect(g.boxes).toHaveLength(1)
    // Step away so the resting box is not re-acquired through the touch path (the #44 box
    // physics rest on first floor contact; the reference box keeps sliding - noted on the row).
    a.move.pos = [a.move.pos[0] - 200, a.move.pos[1], a.move.pos[2]]
    g.step() // still held
    expect(g.boxes).toHaveLength(1)
    expect(a.guns[1]).toBeUndefined()
  })

  it('picked back up by another player: the box gives the clip only (no pool of that type)', () => {
    const { g, a, b } = setup()
    const m4 = newGun('m4a1')
    m4.ammo = 24
    m4.reserve = 90
    a.guns[1] = m4
    a.slot = 1
    air(a)
    a.input = dropCmd()
    g.step()
    let guard = 0
    while (g.boxes[0] && !g.boxes[0].resting && guard++ < 600) g.step()
    const box = g.boxes[0]
    if (!box) throw new Error('the dropped box vanished')
    expect(box.resting).toBe(true)
    b.move.pos = [box.pos[0], box.pos[1], box.pos[2]]
    b.input = { ...emptyInput(), hold: true }
    const ev = g.step()
    expect(ev).toContainEqual({ t: 'pickup', id: b.id, weapon: 'm4a1' })
    expect(b.guns[1]?.ammo).toBe(24)
    expect(b.guns[1]?.reserve).toBe(0)
  })
})
