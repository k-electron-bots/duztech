import { describe, expect, it } from 'vitest'
import { botMemOf, botThink } from '../src/bot'
import { noteSeen } from '../src/botwatch'
import { SAFE_SILENCER_TICKS, type SilencerView, silencerDecision } from '../src/botsilencer'
import { TICK_RATE } from '../src/constants'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

/** One Update period in 10 ms frames (bot.cpp:65-80). */
const UPDATE_FRAMES = 12

// Silencer check [R] (CCSBot::SilencerCheck, cs_bot_weapon.cpp:760-800, REGAMEDLL_FIXES branch, which the oracle builds with):
// no toggle while defusing, reloading or attacking; only a weapon with a removable silencer (m4a1, usp); not within 3.5 s of
// last seeing an enemy; not with enemies nearby; the secondary-attack timer must be clear; no shield; and the bot toggles when
// the silencer state differs from (PrefersSilencer || skill > 0.7).
const ok: SilencerView = {
  defusing: false,
  reloading: false,
  attacking: false,
  hasSilencerWeapon: true,
  sinceSawEnemy: SAFE_SILENCER_TICKS,
  nearbyEnemies: 0,
  secondaryReady: true,
  silencerOn: false,
  prefersSilencer: false,
  skill: 0.8,
  hasShield: false,
}

describe('silencerDecision (cs_bot_weapon.cpp:760-800)', () => {
  it('the wait is 3.5 s', () => {
    expect(SAFE_SILENCER_TICKS).toBe(Math.round(3.5 * TICK_RATE))
  })
  it('a qualifying bot with skill over 0.7 and the silencer off toggles it on', () => {
    expect(silencerDecision(ok)).toBe('toggle')
  })
  it('each gate disqualifies on its own', () => {
    expect(silencerDecision({ ...ok, defusing: true })).toBe('none')
    expect(silencerDecision({ ...ok, reloading: true })).toBe('none')
    expect(silencerDecision({ ...ok, attacking: true })).toBe('none')
    expect(silencerDecision({ ...ok, hasSilencerWeapon: false })).toBe('none')
    expect(silencerDecision({ ...ok, sinceSawEnemy: SAFE_SILENCER_TICKS - 1 })).toBe('none')
    expect(silencerDecision({ ...ok, nearbyEnemies: 1 })).toBe('none')
    expect(silencerDecision({ ...ok, secondaryReady: false })).toBe('none')
    expect(silencerDecision({ ...ok, hasShield: true })).toBe('none')
  })
  it('the 3.5 s boundary: strictly under waits, exactly 3.5 s may toggle', () => {
    expect(silencerDecision({ ...ok, sinceSawEnemy: SAFE_SILENCER_TICKS - 1 })).toBe('none')
    expect(silencerDecision({ ...ok, sinceSawEnemy: SAFE_SILENCER_TICKS })).toBe('toggle')
  })
  it('want-on is prefers OR skill > 0.7 (0.7 itself is not over)', () => {
    expect(silencerDecision({ ...ok, skill: 0.7 })).toBe('none')
    expect(silencerDecision({ ...ok, skill: 0.71 })).toBe('toggle')
    expect(silencerDecision({ ...ok, skill: 0.1, prefersSilencer: true })).toBe('toggle')
  })
  it('a bot that already has what it wants leaves the silencer alone, and takes it off when it no longer wants it', () => {
    expect(silencerDecision({ ...ok, silencerOn: true })).toBe('none')
    expect(silencerDecision({ ...ok, silencerOn: true, skill: 0.5 })).toBe('toggle')
    expect(silencerDecision({ ...ok, skill: 0.5 })).toBe('none')
  })
})

const prof = (skill: number, prefersSilencer = false) => ({
  skill,
  aggression: 0.5,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
  prefersSilencer,
})
function solo(weaponId: string) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'far', 'CT', false) // an enemy alive and far away, out of sight (a bot with no enemy left keeps its knife)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  ;(g.players.get(2) as Player).move.pos = [-2900, 900, 224]
  const gun = newGun(weaponId)
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  return { g, a, gun }
}
// The bot is held at its start every tick, so it never walks into the far enemy and the scene stays quiet.
const pin = (a: Player) => {
  a.move.pos = [-1544, -1030, 224]
  a.move.vel = [0, 0, 0]
}
// Safe time (15 + 5 x aggression s, knife out) has to pass first: a bot with its knife out has no silencer to touch.
const SETTLE = 2200
function run(
  weaponId: string,
  p: ReturnType<typeof prof>,
  ticks = SETTLE,
  each?: (a: Player, g: Game) => void,
) {
  const { g, a, gun } = solo(weaponId)
  const rng = new Rng(3)
  for (let i = 0; i < ticks; i++) {
    pin(a)
    each?.(a, g)
    botThink(g, a, rng, p)
    g.step()
  }
  return gun
}

describe('silencer wired into botThink', () => {
  it('a skill 0.9 bot with a quiet field puts the m4a1 silencer on', () => {
    expect(run('m4a1', prof(0.9)).silenced).toBe(true)
  })
  it('works for the usp too', () => {
    expect(run('usp', prof(0.9)).silenced).toBe(true)
  })
  it('a skill 0.5 bot that does not prefer it leaves it off', () => {
    expect(run('m4a1', prof(0.5)).silenced).toBe(false)
  })
  it('a skill 0.5 bot that prefers it puts it on', () => {
    expect(run('m4a1', prof(0.5, true)).silenced).toBe(true)
  })
  it('a weapon without a silencer is left alone (no toggle input)', () => {
    expect(run('ak47', prof(0.9)).silenced).toBe(false)
  })
  it('a bot that saw an enemy under 3.5 s ago does not touch it', () => {
    const gun = run('m4a1', prof(0.9), SETTLE, (a, g) => {
      const m = botMemOf(a)
      if (m) {
        m.lastEngaged = g.tick - 100 // 1.0 s ago at 100 Hz, always under 3.5 s
        m.lastSaw = g.tick - 100 // the stamp GetTimeSinceLastSawEnemy reads
      }
    })
    expect(gun.silenced).toBe(false)
  })
  it('a closed secondary-attack timer blocks the toggle: the bot sends no attack2 at all', () => {
    const { g, a, gun } = solo('m4a1')
    gun.nextSecondaryTick = g.tick + 10_000
    const rng = new Rng(3)
    let presses = 0
    for (let i = 0; i < SETTLE; i++) {
      pin(a)
      botThink(g, a, rng, prof(0.9))
      if (a.input.scope) presses++
      g.step()
    }
    expect(gun.silenced).toBe(false)
    expect(presses).toBe(0)
  })
  // Gates the sight gate does not subsume: each must stop attack2 on its own (zero presses, silencer stays off).
  const presses = (each: (a: Player, g: Game, gun: ReturnType<typeof newGun>) => void) => {
    const { g, a, gun } = solo('m4a1')
    const rng = new Rng(3)
    let n = 0
    for (let i = 0; i < SETTLE; i++) {
      pin(a)
      each(a, g, gun)
      botThink(g, a, rng, prof(0.9))
      // Stamps must be written after the first Update, as in the real game: noteSeen lives inside Updates (bot.ts:534, 585), nothing stamps before one.
      // The bot's memory only exists after its first think, and the first Update (the first think is not one at real cadence) opens a fresh
      // watch record (bot.ts watchRound), wiping a stamp that landed before it. So the stamp only counts from the second Update, and the
      // first Update's attack2 persists until that Update's ResetCommand (bot.cpp:77-80). Presses are counted from the second Update on.
      // SUPERSEDED: counted from tick 2 (every think was an Update).
      if (i >= 2 * UPDATE_FRAMES && a.input.scope) n++
      g.step()
    }
    return { n, silenced: gun.silenced }
  }
  it('a reload in flight (long after the last fight) blocks the toggle', () => {
    const r = presses((_a, g, gun) => {
      gun.reloadDoneTick = g.tick + 10_000
    })
    expect(r).toEqual({ n: 0, silenced: false })
  })
  it('a nearby enemy heard or stamped but not recently engaged blocks the toggle', () => {
    const r = presses((a, g) => {
      const m = botMemOf(a)
      if (m) noteSeen(m.watch, 2, true, g.tick) // lastSaw stays old: only the nearby count gates
    })
    expect(r).toEqual({ n: 0, silenced: false })
  })
  it('an open deploy timer blocks the toggle', () => {
    const r = presses((_a, g, gun) => {
      gun.deployUntilTick = g.tick + 10_000
    })
    expect(r).toEqual({ n: 0, silenced: false })
  })
})
