import { describe, expect, it } from 'vitest'
import { Game, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { currentSpread, newGun } from '../src/gun'
import { weapon } from '../src/weapons'

const map = loadArena()
const mk = () => {
  const g = new Game(map, 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step() // both spawn: the first round is still in freeze
  return { g, a, b }
}
const aimAt = (
  g: Game,
  from: number,
  to: number,
  dzAim = 64,
  lateral = 0,
): Pick<PlayerInput['cmd'], 'yaw' | 'pitch'> => {
  const s = g.players.get(from)
  const t = g.players.get(to)
  if (!s || !t) throw new Error('x')
  const e = g.eyePos(s)
  const dx = t.move.pos[0] - e[0]
  const dy = t.move.pos[1] + lateral - e[1]
  const dz = t.move.pos[2] + dzAim - e[2]
  return {
    yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
    pitch: (-Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI,
  }
}

describe('game seam', () => {
  it('spawns Red (T) east with a glock and Blue (CT) west with a USP, facing the entity angles (reference layout)', () => {
    const { a, b } = mk()
    expect(a.alive && b.alive).toBe(true)
    // Red (T): info_player_deathmatch spawns, east side (mean x -1085). Every arena spawn
    // entity carries angles 0 0 0, so both teams spawn facing yaw 0 (row 1.123, map data).
    expect(a.move.pos[0]).toBeGreaterThan(-1200)
    expect(a.move.yaw).toBe(0)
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

  it('pins the spawn pistols by team: Blue (CT) gets a USP, Red (T) a glock', () => {
    const { a, b } = mk()
    expect(a.team).toBe('T')
    expect(a.guns[2]?.weaponId).toBe('glock18')
    expect(b.team).toBe('CT')
    expect(b.guns[2]?.weaponId).toBe('usp')
    expect(b.guns[2]?.silenced).toBe(false)
    expect(b.guns[2]?.acc).toBe(0.92)
  })

  it('kills an enemy with sustained point-blank deagle fire and awards the frag and the round, and they return at the next round start', () => {
    const { g, a, b } = mk()
    a.move.pos = [-1500, -500, -64]
    b.move.pos = [-1450, -500, -64]
    a.guns[2] = newGun('deagle')
    b.armor = 0
    const kills: string[] = []
    for (let i = 0; i < 700 && b.alive; i++) {
      // re-aimed 12-06 for the live pose: head window at 50u, victim yaw 0, measured by first-shot grid (head cells z 58..62 x lateral 0..2; centre z 60, lateral 1); was z 64 centre
      const aim = aimAt(g, 1, 2, 60, 1)
      a.input = { ...a.input, fire: i % 2 === 0, cmd: { ...a.input.cmd, ...aim } }
      for (const e of g.step()) if (e.t === 'kill') kills.push(`${e.killer}>${e.victim}`)
    }
    expect(b.alive).toBe(false)
    expect(kills).toEqual(['1>2'])
    expect(a.kills).toBe(1)
    expect(g.score.T).toBe(1)
    for (let i = 0; i < 520; i++) g.step() // the 5.0 s round-end dwell (row 1.102) plus a few ticks
    expect(b.alive).toBe(true)
    expect(b.health).toBe(100)
  })

  // Sim-constructed mechanism seam isolating the silencer path (toggle, 3.13 s fire block, silenced
  // flag) - NOT a recorded capture, so the facing is the test's choice (judge 12-05 (3)); the
  // expected damages are computed from base x4 at 50u, not quoted from a log.
  it('USP silencer through the game: secondary attack toggles, blocks fire 3.13 s, then hits at the silenced 30 base damage and flags the shot', () => {
    const { g, a, b } = mk()
    a.move.pos = [-1500, -500, -64]
    // side-on: from the front the extended aiming arm (z to 57.9) clips a level head shot - the
    // arms-horizontal onehanded layout (the sandbag rig binary-logged 5/6 arm that way, issue
    // #68). Side-on the arm chain leaves the head line clear (as in victim-flinch.test.ts). Set
    // via the input cmd: the step loop re-applies cmd.yaw to move.yaw every tick.
    a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: 90 } }
    b.move.pos = [-1450, -500, -64]
    a.armor = 0
    a.health = 100000
    const usp = b.guns[2] as ReturnType<typeof newGun>
    for (let i = 0; i < 80; i++) g.step() // past the 0.75 s deploy delay (issue #39)
    const hits: number[] = []
    const shots: boolean[] = []
    const run = (n: number, input: Partial<PlayerInput>) => {
      for (let i = 0; i < n; i++) {
        // Per-bone onehanded (docs/hitbox-bone-armed-frame0.md seq 19), victim side-on (yaw 90):
        // the head centre lands at world (x +1.64, y -0.38, z +63.78) - aim there (the union
        // envelope's wider head hid the offset).
        const eye = g.eyePos(b)
        // Re-aimed 12-06 for the live pose: head window side-on at 50u (live-box largest head region, margin 1u): lateral +10, z 57.5
        const hx = a.move.pos[0]
        const hy = a.move.pos[1] + 10
        const hz = a.move.pos[2] + 57.5
        const aim = {
          yaw: (Math.atan2(hy - eye[1], hx - eye[0]) * 180) / Math.PI,
          pitch: (-Math.atan2(hz - eye[2], Math.hypot(hx - eye[0], hy - eye[1])) * 180) / Math.PI,
        }
        b.input = { ...b.input, cmd: { ...b.input.cmd, ...aim }, ...input }
        for (const e of g.step()) {
          if (e.t === 'hit') hits.push(e.dmg)
          if (e.t === 'shot') shots.push(e.silenced)
        }
      }
    }
    // aim is the head (x4) at 50u: floor(34 * 0.79^0.1) = 33 -> 132; silenced floor(30 * 0.79^0.1) = 29 -> 116
    run(1, { fire: true })
    run(20, { fire: false })
    expect(shots).toEqual([false])
    expect(hits[0]).toBe(132)
    // secondary attack (edge): silencer fits, the gun can't fire for 3.13 s
    run(1, { scope: true })
    run(1, { scope: false })
    expect(usp.silenced).toBe(true)
    run(1, { fire: true })
    run(1, { fire: false })
    run(250, { fire: false })
    run(1, { fire: true })
    expect(shots).toEqual([false])
    run(60, { fire: false })
    run(1, { fire: true })
    run(1, { fire: false })
    expect(shots).toEqual([false, true])
    expect(hits[hits.length - 1]).toBe(116)
  })

  it('M4A1 first-shot deploy cone holds across switchSlot, round restart and reload (#90)', () => {
    const { g, a } = mk()
    const M4 = weapon('m4a1')
    const stand = { speed2d: 0, onGround: true, ducked: false }
    const cone = () => {
      const gun = a.guns[1]
      if (!gun) throw new Error('no primary')
      return currentSpread(M4, gun, stand)
    }
    a.guns[1] = newGun('m4a1')
    a.input = { ...a.input, slot: 1 }
    for (let i = 0; i < 100; i++) g.step() // switch + deploy gate + freeze
    expect(cone()).toBeCloseTo(0.02 * 0.2, 6) // first shot after the deploy
    a.input = { ...a.input, slot: 0, fire: true }
    g.step()
    a.input = { ...a.input, fire: false }
    g.step()
    expect(cone()).toBeCloseTo(0.02 * (0.3 + 1 / 220), 6) // FIXES float ladder after the first shot (weapons.h:1386)
    // round restart re-arms
    g.startRound()
    for (let i = 0; i < 650; i++) g.step() // 6 s freeze again
    expect(cone()).toBeCloseTo(0.02 * 0.2, 6)
    // slot switch away and back re-arms
    a.input = { ...a.input, slot: 2 }
    g.step()
    a.input = { ...a.input, slot: 1 }
    g.step()
    a.input = { ...a.input, slot: 0 }
    for (let i = 0; i < 140; i++) g.step() // deploy gate outlasts 60 ticks
    expect(cone()).toBeCloseTo(0.02 * 0.2, 6)
    // fire once so the reload re-arm is exercised on a used gun, then reload
    a.input = { ...a.input, fire: true }
    g.step()
    a.input = { ...a.input, fire: false }
    g.step()
    expect(cone()).toBeCloseTo(0.02 * (0.3 + 1 / 220), 6)
    for (let i = 0; i < 10; i++) g.step() // the attack cycle must finish first (reload gate, #90 r3)
    a.input = { ...a.input, reload: true }
    g.step()
    a.input = { ...a.input, reload: false }
    expect(cone()).toBeCloseTo(0.02 * 0.2, 6)
  })

  it('wall penetration through the game: an M4A1 lands exactly the recorded 14 through the 8u ledge wall, a USP and glock do nothing', () => {
    // Recorded 2f positive (issue #5 comment 7376842580): 14 applied through this wall, chest. Open air at this range would be 32.
    // Unwiring the pen spec or the path in game.ts gives no hit or a different value, so this fails.
    const run = (weaponId: string) => {
      const { g, a, b } = mk()
      a.move.pos = [-2464 - 15.9, 200, 224]
      b.move.pos = [-2456 + 16 + 14, 200, 224]
      a.armor = 0
      b.armor = 0
      a.guns[2] = newGun(weaponId)
      const hits: number[] = []
      // The recorded 2f-positive event is mid-fight, not a deploy shot. Fire one priming shot
      // into the west void (spawn yaw 180) so the measured shots use the burst-base cone like
      // the recording did; the deploy shot's tighter cone would land the same aim in the head.
      a.input = { ...a.input, fire: true }
      g.step()
      a.input = { ...a.input, fire: false }
      for (let i = 0; i < 60; i++) {
        // re-aimed 12-06 for the live pose: chest (14 through the wall) is measured at z 54..58 x lateral -8..4; centre z 56, lateral -2 (was z 64)
        const aim = aimAt(g, 1, 2, 56, -2)
        a.input = { ...a.input, fire: i % 20 === 0, cmd: { ...a.input.cmd, ...aim } }
        for (const e of g.step()) if (e.t === 'hit') hits.push(e.dmg)
      }
      return hits
    }
    const m4 = run('m4a1')
    expect(m4.length).toBeGreaterThan(0)
    for (const d of m4) expect(d).toBe(14)
    expect(run('usp')).toEqual([])
    expect(run('glock18')).toEqual([])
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
      a.input = { ...a.input, fire: i % 2 === 0, cmd: { ...a.input.cmd, ...aimAt(g, 1, 2, 60, 1) } }
      g.step() // aim re-aimed 12-06 onto the live head window (z 60, lateral 1) so the shots still land
    }
    expect(b.health).toBe(100)
  })

  it('walking onto an armoury pickup equips it, and it stays gone until the next round (no timed respawn)', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    expect(a.guns[1]).toBeUndefined() // sidearm only: no primary yet
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(a.slot).toBe(1)
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(false)
    for (let i = 0; i < 20 * 100 + 2; i++) g.step()
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(false)
    g.startRound()
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(true)
  })
  // Row 1.121 [R] source-read (CArmoury::ArmouryTouch, weapons.cpp): a primary armoury item is
  // ignored while the toucher already has a primary (m_bHasPrimary), without using up the item.
  it('an armoury primary is ignored while holding a primary: no swap, no pickup event, item stays', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.guns[1] = newGun('awp')
    a.slot = 2
    a.move.pos = [...pk.pos]
    const ev = g.step()
    expect(a.guns[1]?.weaponId).toBe('awp')
    expect(a.slot).toBe(2) // no auto-switch either
    expect(ev.some((e) => e.t === 'pickup')).toBe(false)
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(true)
  })

  // Literal source pin (row 1.121 amendment): under REGAMEDLL_FIXES CArmoury has its own
  // SetObjectCollisionBox (weapons.cpp:2847) absmin = origin + (-16,-16,0), absmax = origin +
  // (16,16,16) - the model bounds are never used. The player abs box is the hull +-16 plus the
  // 1u touch epsilon: reach 16+1+16 = 33 on BOTH x and y; z span origin 0..16 against
  // [feet-1, feet+73] standing. The z probes use 0.4u margins: one step of gravity from rest
  // drifts the feet by 0.08 before the touch check.
  it('armoury touch box is exactly 16+1+16 on x and y, z span 0..16 vs the player hull + epsilon', () => {
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    const probe = (dx: number, dy: number, dz: number): boolean => {
      const { g, a } = mk()
      a.move.pos = [pk.pos[0] + dx, pk.pos[1] + dy, pk.pos[2] + dz]
      a.move.vel = [0, 0, 0]
      g.step()
      return a.guns[1]?.weaponId === 'm4a1'
    }
    expect(probe(33, 0, 0)).toBe(true)
    expect(probe(33.001, 0, 0)).toBe(false)
    expect(probe(-33, 0, 0)).toBe(true)
    expect(probe(0, 33, 0)).toBe(true)
    expect(probe(0, 33.001, 0)).toBe(false)
    expect(probe(0, -33, 0)).toBe(true)
    expect(probe(0, 0, 17)).toBe(true) // feet at box top 16 + 1 epsilon
    expect(probe(0, 0, 17.4)).toBe(false)
    expect(probe(0, 0, -72.5)).toBe(true) // feet+73 within the box base
    expect(probe(0, 0, -73.5)).toBe(false)
  })

  it('the ignored item is still there once the primary is gone (dropped), and is then taken', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.guns[1] = newGun('awp')
    a.move.pos = [...pk.pos]
    g.step()
    delete a.guns[1]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(false)
  })
})
