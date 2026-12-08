import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SPARE_MAGS,
  FREEZE_SECONDS,
  ROUND_END_DWELL_SECONDS,
  ROUND_TIME_SECONDS,
  TICK_RATE,
} from '../src/constants'
import { carriedReserve, drownTickAt, Game, type GameEvent, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove } from '../src/movement'
import type { Vec3 } from '../src/vec'

const map = loadArena()
const FREEZE = FREEZE_SECONDS * TICK_RATE
const DWELL = ROUND_END_DWELL_SECONDS * TICK_RATE

/** 2v2 (ids 1,2 T; 3,4 CT), round 1 started by hand, still in freeze. */
function setup() {
  const g = new Game(map, 7)
  g.awaitingStart = false
  const t = [g.addPlayer(1, 't1', 'T'), g.addPlayer(2, 't2', 'T')]
  const ct = [g.addPlayer(3, 'c1', 'CT'), g.addPlayer(4, 'c2', 'CT')]
  g.startRound()
  return { g, t: t as [Player, Player], ct: ct as [Player, Player] }
}
const live = (g: Game) => {
  while (g.phase === 'freeze') g.step()
}
/** Simulate an elimination without gunplay (gunplay is covered in game.test.ts). */
const kill = (...ps: Player[]) => {
  for (const p of ps) {
    p.alive = false
    p.health = 0
  }
}
const stepN = (g: Game, n: number) => {
  const ev: GameEvent[] = []
  for (let i = 0; i < n; i++) ev.push(...g.step())
  return ev
}
const spawnsOf = (team: 'T' | 'CT') => map.spawnAir[team].map((s) => s.join(','))

describe('round flow: states and timing', () => {
  it('pins the reference numbers: freeze 6 s, dwell 5.0 s, round timer 5 min, 2 spare mags', () => {
    expect([
      FREEZE_SECONDS,
      ROUND_END_DWELL_SECONDS,
      ROUND_TIME_SECONDS,
      DEFAULT_SPARE_MAGS,
    ]).toEqual([6, 5, 300, 2])
  })

  it('starts in freeze and goes live after exactly FREEZE_SECONDS (6 s)', () => {
    const { g } = setup()
    expect(g.phase).toBe('freeze')
    stepN(g, FREEZE - 1)
    expect(g.phase).toBe('freeze')
    g.step()
    expect(g.phase).toBe('live')
  })

  it('round end dwell is exactly 5.0 s from the deciding kill, then a new freeze round starts', () => {
    const { g, t, ct } = setup()
    live(g)
    kill(ct[0], ct[1])
    g.step()
    expect(g.phase).toBe('dwell')
    const decided = g.tick
    stepN(g, DWELL - 1)
    expect(g.tick).toBe(decided + DWELL - 1)
    expect(g.phase).toBe('dwell')
    g.step()
    expect(g.phase).toBe('freeze')
    expect(g.tick - decided).toBe(500)
    expect(t[0].alive && ct[0].alive).toBe(true)
  })

  it('time expiry does not end the round (VERIFIED inert on this map)', () => {
    const { g } = setup()
    const ev = stepN(g, FREEZE + (ROUND_TIME_SECONDS + 30) * TICK_RATE)
    expect(ev.filter((e) => e.t === 'roundEnd' || e.t === 'spawn').length).toBe(0)
    expect(g.phase).toBe('live')
    expect(g.score).toEqual({ T: 0, CT: 0 })
  })
})

describe('round flow: win condition', () => {
  it('a team wipe ends the round for the other team and scores one round', () => {
    const { g, t, ct } = setup()
    live(g)
    kill(ct[0])
    const evs = g.step()
    expect(g.phase).toBe('live') // one enemy still alive
    expect(evs.some((e) => e.t === 'roundEnd')).toBe(false)
    kill(ct[1])
    const ev = g.step()
    expect(ev).toContainEqual({ t: 'roundEnd', winner: 'T' })
    expect(g.roundWinner).toBe('T')
    expect(g.score).toEqual({ T: 1, CT: 0 })
    expect(t[0].alive).toBe(true)
  })

  it('the other team can win too', () => {
    const { g, t } = setup()
    live(g)
    kill(...t)
    g.step()
    expect(g.roundWinner).toBe('CT')
    expect(g.score).toEqual({ T: 0, CT: 1 })
  })

  // Row 1.167 [R]: the source runs CheckWinConditions inside EVERY death (player.cpp:2237 Killed ->
  // CheckWinConditions at :2571 after DEAD_DYING :2414); the first team emptied loses and the round is decided
  // once (guard multiplay_gamerules.cpp:897 / :888). A mutual wipe is therefore decided by who died FIRST, never by a tick-end tally.
  // Cross-player order inside one tick is the engine's usercmd order (unknowable from source): the
  // sim's documented tie rule is player join order (ascending id), each death checked at once.
  const sameTickSuicides = (tId: number, ctId: number) => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    // Players step in join (insertion) order, which is ascending id here.
    const add = (id: number) => g.addPlayer(id, `p${id}`, id === tId ? 'T' : 'CT')
    const [t, ct] = tId < ctId ? [add(tId), add(ctId)] : [add(ctId), add(tId)].reverse()
    g.step()
    t.input = { ...t.input, suicide: true }
    ct.input = { ...ct.input, suicide: true }
    const ev = g.step()
    return { g, ev, t, ct }
  }

  it('same-tick mutual wipe: the team emptied FIRST loses (T id first -> CT wins)', () => {
    const { g, ev, t, ct } = sameTickSuicides(1, 2)
    expect(t.alive || ct.alive).toBe(false)
    expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([{ t: 'roundEnd', winner: 'CT' }])
    expect(g.roundWinner).toBe('CT')
    expect(g.score).toEqual({ T: 0, CT: 1 })
  })

  it('same-tick mutual wipe: CT id first -> CT is emptied first -> T wins', () => {
    const { g, ev } = sameTickSuicides(2, 1)
    expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([{ t: 'roundEnd', winner: 'T' }])
    expect(g.score).toEqual({ T: 1, CT: 0 })
  })

  it('a drowning shooter dies in PreThink before his PostThink fire: the CT target lives and CT wins', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    for (let i = 0; i < 80; i++) g.step() // let the glock deploy (0.75 s) before the shot
    const WET: Vec3 = [-1800, -600, -250] // the water channel from the drowning tests
    a.move.pos = [...WET]
    a.move.vel = [0, 0, 0]
    a.health = 3 // this tick's 3-damage drown tick kills him
    b.move.pos = [-1760, -600, -250]
    b.move.vel = [0, 0, 0]
    b.armor = 0
    b.helmet = false
    b.health = 20 // one glock chest hit (25) would kill
    const eye = g.eyePos(a)
    const dz = b.move.pos[2] + 50 - eye[2]
    a.input = {
      ...a.input,
      fire: true,
      firePresses: 1,
      cmd: { ...a.input.cmd, yaw: 0, pitch: (-Math.atan2(dz, 40) * 180) / Math.PI },
    }
    a.drownSince = g.tick - drownTickAt(0) + 1 // the drown tick lands on the step below
    const ev = g.step()
    expect(a.alive).toBe(false)
    expect(b.alive).toBe(true)
    expect(ev).toContainEqual({ t: 'roundEnd', winner: 'CT' })
    expect(g.score).toEqual({ T: 0, CT: 1 })
  })

  // Each death site (bullet, drown, fall) must run the check itself: the first death of the tick
  // decides even though another team's last player dies later in the same tick (a tick-end tally
  // would read both teams empty).
  const WET2: Vec3 = [-1800, -600, -250]
  const firstDeathThenSuicide = (site: 'bullet' | 'drown' | 'fall') => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', site === 'bullet' ? 'CT' : 'T')
    const b = g.addPlayer(2, 'b', site === 'bullet' ? 'T' : 'CT')
    const c = site === 'bullet' ? g.addPlayer(3, 'c', 'CT') : b
    g.step()
    for (let i = 0; i < 80; i++) g.step()
    if (site !== 'fall') {
      a.move.pos = [...WET2]
      a.move.vel = [0, 0, 0]
    }
    if (site === 'bullet') {
      b.move.pos = [-1760, -600, -250]
      b.move.vel = [0, 0, 0]
      b.armor = 0
      b.helmet = false
      b.health = 20
      const eye = g.eyePos(a)
      const dz = b.move.pos[2] + 50 - eye[2]
      a.input = {
        ...a.input,
        fire: true,
        firePresses: 1,
        cmd: { ...a.input.cmd, yaw: 0, pitch: (-Math.atan2(dz, 40) * 180) / Math.PI },
      }
    } else if (site === 'drown') {
      a.health = 3
      a.drownSince = g.tick - drownTickAt(0) + 1
    } else {
      a.health = 1
      a.move = newPlayerMove([-2300, -416, -64 + 3]) // 3u over the arena floor: lands on this step
      a.move.fallVelocity = 900
      a.move.vel = [0, 0, -900]
    }
    c.input = { ...c.input, suicide: true }
    const ev = g.step()
    return { g, ev, a, b, c }
  }
  for (const site of ['bullet', 'drown', 'fall'] as const) {
    it(`${site} death is checked at once: it decides before a later same-tick death`, () => {
      const { g, ev, a, b, c } = firstDeathThenSuicide(site)
      expect(site === 'bullet' ? b.alive : a.alive).toBe(false)
      expect(c.alive).toBe(false)
      expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([{ t: 'roundEnd', winner: 'CT' }])
      expect(g.score).toEqual({ T: 0, CT: 1 })
    })
  }

  it('a player killed by his OWN landing still fires that tick (source PostThink: fire :5387 runs before fall damage :5394)', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step()
    for (let i = 0; i < 80; i++) g.step() // glock deployed
    a.move = newPlayerMove([-2300, -416, -64 + 3]) // lands on this step
    a.move.fallVelocity = 900
    a.move.vel = [0, 0, -900]
    a.health = 1 // the landing kills him
    b.move.pos = [-2260, -416, -64]
    b.move.vel = [0, 0, 0]
    b.armor = 0
    b.helmet = false
    b.health = 20 // one glock chest hit kills
    const eye = g.eyePos(a)
    const dz = b.move.pos[2] + 50 - eye[2]
    a.input = {
      ...a.input,
      fire: true,
      firePresses: 1,
      cmd: { ...a.input.cmd, yaw: 0, pitch: (-Math.atan2(dz, 40) * 180) / Math.PI },
    }
    g.step()
    expect(a.alive).toBe(false)
    expect(b.alive).toBe(false) // his shot still resolved
    expect(g.score).toEqual({ T: 0, CT: 1 }) // the landing death decided the round first
  })

  it('the first death decides: a later same-tick death of the winner does not re-score', () => {
    const { g } = sameTickSuicides(1, 2)
    stepN(g, 30)
    expect(g.score).toEqual({ T: 0, CT: 1 })
  })

  it('the round is decided once: later deaths in the dwell do not score again', () => {
    const { g, t, ct } = setup()
    live(g)
    kill(...ct)
    g.step()
    kill(...t)
    stepN(g, 50)
    expect(g.score).toEqual({ T: 1, CT: 0 })
    expect(g.roundWinner).toBe('T')
  })

  it('no round is decided while a team is empty', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    g.addPlayer(1, 'solo', 'T')
    g.startRound()
    stepN(g, FREEZE + 200)
    expect(g.phase).toBe('live')
  })

  it('real kills drive it: a dead player stays dead and the kill scores the round, not a frag count', () => {
    const { g, t, ct } = setup()
    live(g)
    ct[0].health = 1
    ct[1].health = 1
    ct[0].armor = ct[1].armor = 0
    // both CT stand in front of T1 who holds a deagle
    t[0].move.pos = [-1500, -500, -64]
    ct[0].move.pos = [-1450, -500, -64]
    ct[1].move.pos = [-1450, -440, -64]
    t[0].guns[2] = newGun('deagle')
    t[0].slot = 2
    for (const c of ct) c.input = { ...c.input }
    const aim = (to: Player) => {
      const e = g.eyePos(t[0])
      const dx = to.move.pos[0] - e[0]
      const dy = to.move.pos[1] - 1 - e[1]
      return {
        yaw: (Math.atan2(dy, dx) * 180) / Math.PI,
        pitch:
          (-Math.atan2(
            to.move.pos[2] +
              48 -
              e[2] /* re-aimed 12-06 for the live pose: chest window (z 48, lateral -1); the test asserts no hitgroup, any hit kills a 1 hp victim; was z 64 */,
            Math.hypot(dx, dy),
          ) *
            180) /
          Math.PI,
      }
    }
    for (let i = 0; i < 600 && g.phase === 'live'; i++) {
      const target = ct.find((c) => c.alive) ?? ct[0]
      t[0].input = { ...t[0].input, fire: i % 2 === 0, cmd: { ...t[0].input.cmd, ...aim(target) } }
      g.step()
    }
    expect(g.roundWinner).toBe('T')
    expect(t[0].kills).toBe(2)
  })
})

describe('round flow: restart', () => {
  it('teleports every player, survivors included, onto their own team spawns', () => {
    const { g, t, ct } = setup()
    live(g)
    t[0].move.pos = [-1500, -500, -64] // survivor wandered off a spawn
    kill(...ct)
    stepN(g, 1 + DWELL)
    for (const p of [...t, ...ct]) {
      expect(spawnsOf(p.team)).toContain(p.move.pos.join(','))
      expect(p.alive).toBe(true)
      expect(p.health).toBe(100)
    }
    expect(t[0].move.pos).not.toEqual([-1500, -500, -64])
  })

  it('survivors keep their weapons with the current clip; no weapon swap for the held slot', () => {
    const { g, t, ct } = setup()
    live(g)
    const m4 = newGun('m4a1')
    m4.ammo = 17
    t[0].guns[1] = m4
    t[0].slot = 1
    ;(t[0].guns[2] as NonNullable<(typeof t)[0]['guns'][2]>).ammo = 5
    kill(...ct)
    stepN(g, 1 + DWELL)
    expect(t[0].slot).toBe(1)
    expect(t[0].guns[1]?.weaponId).toBe('m4a1')
    expect(t[0].guns[1]?.ammo).toBe(17) // current clip, not refilled to the magazine size
    expect(t[0].guns[2]?.ammo).toBe(5)
  })

  it('carry-over starts clean: reload, scope and recoil timers do not survive the restart', () => {
    const { g, t, ct } = setup()
    live(g)
    const awp = newGun('awp')
    awp.scoped = 1
    awp.reloadDoneTick = g.tick + 999
    awp.punchPitch = 5
    t[0].guns[1] = awp
    t[0].slot = 1
    kill(...ct)
    stepN(g, 1 + DWELL)
    const k = t[0].guns[1]
    expect([k?.scoped, k?.reloadDoneTick, k?.punchPitch]).toEqual([0, 0, 0])
  })

  it('reserve ammo carry-over is isolated in carriedReserve (UNVERIFIED) and is what the restart applies', () => {
    const kept = newGun('m4a1')
    kept.reserve = 41
    expect(carriedReserve(kept)).toBe(41)
    const { g, t, ct } = setup()
    live(g)
    t[0].guns[1] = kept
    t[0].slot = 1
    kill(...ct)
    stepN(g, 1 + DWELL)
    expect(t[0].guns[1]?.reserve).toBe(carriedReserve(kept))
  })

  it('a survivor keeps a fitted silencer on the M4A1 and on the USP', () => {
    const { g, t, ct } = setup()
    live(g)
    t[0].guns[1] = Object.assign(newGun('m4a1'), { silenced: true })
    ct[0].guns[2] = Object.assign(newGun('usp'), { silenced: true })
    kill(t[1], ct[1]) // T1 and CT1 are left
    g.step()
    expect(g.phase).toBe('live')
    kill(ct[0]) // CT1 dies: T1 survives, CT1 gets the default loadout
    g.step()
    expect(g.roundWinner).toBe('T')
    stepN(g, DWELL)
    expect(t[0].guns[1]?.silenced).toBe(true)
    expect(ct[0].guns[2]?.silenced).toBe(false) // dead: default loadout
  })

  it('the KickBack direction (m_iDirection) lives on the weapon: a survivor keeps a flipped one, a dead player gets a fresh gun at direction 0', () => {
    const { g, t, ct } = setup()
    live(g)
    t[0].guns[1] = Object.assign(newGun('m4a1'), { kickDir: 1 as const }) // flipped away from the fresh -1
    ct[0].guns[1] = Object.assign(newGun('m4a1'), { kickDir: 1 as const })
    kill(ct[0], ct[1], t[1]) // T0 survives alone
    g.step()
    stepN(g, DWELL)
    expect(t[0].guns[1]?.kickDir).toBe(1)
    expect(newGun('m4a1').kickDir).toBe(-1) // a freshly created weapon is direction 0
    expect(ct[0].guns[1]?.kickDir ?? -1).toBe(-1) // the dead player's m4a1 is gone (default loadout)
  })

  it('a surviving silenced USP stays silenced into the next round', () => {
    const { g, t, ct } = setup()
    live(g)
    t[0].guns[2] = Object.assign(newGun('usp'), { silenced: true })
    kill(...ct)
    stepN(g, 1 + DWELL)
    expect(t[0].guns[2]?.weaponId).toBe('usp')
    expect(t[0].guns[2]?.silenced).toBe(true)
  })

  it('dead players get the default loadout: knife + team sidearm with two spare mags (source-derived)', () => {
    const { g, t, ct } = setup()
    live(g)
    t[0].guns[1] = newGun('m4a1') // would-be survivor weapon, but this player dies
    kill(t[0], ct[0], ct[1])
    g.step() // T2 alone survives: the round goes to T
    expect(g.roundWinner).toBe('T')
    stepN(g, DWELL)
    const side = t[0].guns[2]
    expect(t[0].guns[1]).toBeUndefined()
    expect(t[0].guns[3]?.weaponId).toBe('knife')
    expect(side?.weaponId).toBe('glock18')
    expect(side?.ammo).toBe(20)
    expect(side?.reserve).toBe(40)
    expect(t[0].slot).toBe(2)
    expect(ct[0].guns[2]?.weaponId).toBe('usp')
    expect(ct[0].guns[2]?.reserve).toBe(24)
  })

  it('ground pickups come back at the round start', () => {
    const { g, t, ct } = setup()
    live(g)
    const pk = map.pickups[0] as (typeof map.pickups)[number]
    t[0].move.pos = [...pk.pos]
    g.step()
    expect(g.pickupAvailable(0)).toBe(false)
    kill(...ct)
    stepN(g, 1 + DWELL)
    expect(g.pickupAvailable(0)).toBe(true)
  })
})

describe('round flow: freeze and no mid-round respawn', () => {
  it('freeze blocks movement and firing, still allows aiming and weapon switching', () => {
    const { g, t } = setup()
    const p = t[0]
    const start = [...p.move.pos]
    const clip = p.guns[2]?.ammo
    p.input = {
      ...p.input,
      fire: true,
      slot: 3,
      cmd: { ...p.input.cmd, forward: 1, yaw: 33, pitch: 10 },
    }
    stepN(g, 50)
    expect(g.phase).toBe('freeze')
    expect(p.move.pos.slice(0, 2)).toEqual(start.slice(0, 2)) // x/y held; z falls (respawn is 25u above the floor, player.cpp:6231)
    expect(p.guns[2]?.ammo).toBe(clip)
    expect(p.move.yaw).toBe(33)
    expect(p.slot).toBe(3)
  })

  it('freeze also blocks reload and scope while weapon switching still works', () => {
    const { g, t } = setup()
    const p = t[0]
    const awp = newGun('awp')
    awp.ammo = 3
    p.guns[1] = awp
    const start = [...p.move.pos]
    p.input = {
      ...p.input,
      fire: true,
      reload: true,
      scope: true,
      slot: 1,
      cmd: { ...p.input.cmd, forward: 1 },
    }
    stepN(g, 50)
    expect(g.phase).toBe('freeze')
    expect(p.slot).toBe(1)
    expect([awp.reloadDoneTick, awp.scoped, awp.ammo]).toEqual([0, 0, 3])
    expect(p.move.pos.slice(0, 2)).toEqual(start.slice(0, 2)) // x/y held; z falls (respawn is 25u above the floor, player.cpp:6231)
  })

  it('movement and firing work once the freeze ends', () => {
    const { g, t } = setup()
    live(g)
    const p = t[0]
    const start = [...p.move.pos]
    p.input = { ...p.input, slot: 2, cmd: { ...p.input.cmd, forward: 1 } }
    stepN(g, 60)
    expect(p.move.pos).not.toEqual(start)
  })

  it('a dead player stays dead for the rest of the live round (no respawn timer)', () => {
    const { g, t } = setup()
    live(g)
    kill(t[0])
    stepN(g, 3000)
    expect(g.phase).toBe('live')
    expect(t[0].alive).toBe(false)
  })

  it('a player who joins after the 20 s respawn window spectates until the next round, one who joins in freeze spawns at once', () => {
    const { g, ct } = setup()
    const early = g.addPlayer(9, 'early', 'T')
    g.step()
    expect(early.alive).toBe(true)
    live(g)
    stepN(g, 20 * TICK_RATE + 1) // past mp_roundrespawn_time, 20 s from freeze end (row 1.187): strictly more than 20 s
    const late = g.addPlayer(10, 'late', 'CT')
    stepN(g, 500)
    expect(late.alive).toBe(false)
    kill(...ct) // the waiting joiner counts as not alive: CT is wiped
    g.step()
    expect(g.roundWinner).toBe('T')
    stepN(g, DWELL)
    expect(late.alive).toBe(true) // enters at the next round start
  })
})

describe('round flow: disconnects and joins', () => {
  it('a player leaving during freeze or dwell does not break the round loop', () => {
    const { g, t, ct } = setup()
    g.removePlayer(t[1].id) // leaves during freeze
    live(g)
    expect(g.phase).toBe('live')
    kill(...ct)
    g.step()
    expect(g.phase).toBe('dwell')
    g.removePlayer(ct[0].id) // leaves during the dwell
    stepN(g, DWELL)
    expect(g.phase).toBe('freeze')
    expect([...g.players.keys()].sort()).toEqual([1, 4])
    expect(t[0].alive && ct[1].alive).toBe(true)
  })

  it('the last alive player leaving ends the round (alive counts are checked every tick)', () => {
    const { g, t, ct } = setup()
    live(g)
    kill(ct[0])
    g.removePlayer(ct[1].id)
    g.step()
    expect(g.roundWinner).toBe('T')
    expect(t[0].alive).toBe(true)
  })

  it('a team that fully disconnects leaves the round live; a joiner on it inside the window spawns alive and the round goes on, into the next round (row 1.187)', () => {
    const { g, t, ct } = setup()
    live(g)
    g.removePlayer(ct[0].id)
    g.removePlayer(ct[1].id)
    stepN(g, 300)
    expect(g.phase).toBe('live') // no opposing players: nothing to decide
    const joiner = g.addPlayer(11, 'new', 'CT')
    g.step()
    expect(joiner.alive).toBe(true) // FPlayerCanRespawn: both teams have players, 3 s after freeze end < 20 s
    expect(g.roundWinner).toBeNull()
    expect(g.phase).toBe('live')
    expect(t[0].alive).toBe(true)
    kill(joiner) // the round now plays out normally: T wins, then the next round starts with everyone alive
    g.step()
    expect(g.roundWinner).toBe('T')
    stepN(g, DWELL)
    expect(g.phase).toBe('freeze')
    expect([t[0].alive, t[1].alive, joiner.alive]).toEqual([true, true, true])
  })
})

// Row 1.186, source: multiplay_gamerules.cpp TeamExterminationCheck :1396-1440,
// Round_Draw :1388, CheckWinConditions callers (Killed player.cpp:2571, ClientDisconnected :3686).
describe('round flow: draw and freeze-time round end (source-derived)', () => {
  const soloT = () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const t = [g.addPlayer(1, 't1', 'T'), g.addPlayer(2, 't2', 'T')]
    g.startRound()
    return { g, t: t as [Player, Player] }
  }
  it('both teams dead with a team that has no members is ROUND_END_DRAW: no score, normal dwell, restart', () => {
    const { g, t } = soloT()
    live(g)
    t[0].input = { ...t[0].input, suicide: true }
    g.step()
    t[0].input = { ...t[0].input, suicide: false }
    expect(g.phase).toBe('live') // one T still alive, CT empty: nothing to decide yet
    t[1].input = { ...t[1].input, suicide: true }
    const ev = stepN(g, 1)
    expect(g.phase).toBe('dwell')
    expect(g.roundWinner).toBe('draw')
    expect(g.score).toEqual({ T: 0, CT: 0 })
    expect(ev.some((e) => e.t === 'roundEnd' && e.winner === 'draw')).toBe(true)
    t[1].input = { ...t[1].input, suicide: false }
    stepN(g, DWELL)
    expect(g.phase).toBe('freeze')
    expect(t[0].alive && t[1].alive).toBe(true)
  })
  it('the last living player leaving while the other team is empty draws the round', () => {
    const { g, t } = soloT()
    live(g)
    kill(t[0])
    g.removePlayer(t[1].id)
    g.step()
    expect(g.roundWinner).toBe('draw')
    expect(g.score).toEqual({ T: 0, CT: 0 })
  })
  it('an empty room does not draw round after round (the check is event driven)', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    g.startRound()
    stepN(g, FREEZE + 2 * DWELL)
    expect(g.roundWinner).toBeNull()
    expect(g.phase).toBe('live')
  })
  it('a suicide that empties a team during freeze time decides the round (no freeze gate in Killed)', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const t = g.addPlayer(1, 't', 'T')
    g.addPlayer(2, 'c', 'CT')
    g.startRound()
    t.input = { ...t.input, suicide: true }
    stepN(g, 1) // same tick: the onDeath check decides, not the tick-end check
    expect(g.roundWinner).toBe('CT')
    expect(g.score).toEqual({ T: 0, CT: 1 })
    expect(g.phase).toBe('dwell')
  })
  it('a disconnect during the dwell leaves no stale check: the next freeze does not draw', () => {
    const g = new Game(map, 7)
    g.awaitingStart = false
    const t = g.addPlayer(1, 't', 'T')
    const c = g.addPlayer(2, 'c', 'CT')
    g.startRound()
    live(g)
    kill(c)
    g.step()
    expect(g.roundWinner).toBe('T')
    g.removePlayer(t.id)
    g.removePlayer(c.id)
    const ev = stepN(g, DWELL + FREEZE + 5)
    expect(g.roundWinner).toBeNull()
    expect(g.score).toEqual({ T: 1, CT: 0 })
    expect(ev.filter((e) => e.t === 'roundEnd')).toEqual([])
  })
})
