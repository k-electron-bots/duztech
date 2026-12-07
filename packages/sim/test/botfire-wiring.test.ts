import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aimGateForClass, botMemOf, botThink } from '../src/bot'
import { Game, type Player } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'
import { cadenceEveryFrame, cadenceReset } from './support/cadence-seam'
import { noticeAlways } from '../src/botnoticable'

// Legacy duel setups assume an enemy in view is noticed at once: this suite opts out of the IsNoticable roll (row 1.196).
noticeAlways()

// Spec 010 B4 as botThink supplies it: the delay after a shot and the safe-time knife.
const prof = (skill: number) => ({
  skill,
  aggression: 1,
  reactionTime: 0.2,
  attackDelay: 0,
  legacy: false,
})
function duel(weapon: string, range: number, dz = 0) {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = 0
  g.phase = 'live'
  const a = g.players.get(1) as Player
  a.move.pos = [-1544, -1030, 224]
  a.move.onGround = true
  a.move.yaw = 90
  a.input.cmd = { ...a.input.cmd, yaw: 90 }
  const foe = g.players.get(2) as Player
  const hold = () => {
    // The foe stays where it was put (no fall, no death) so the range and height are exactly as set.
    foe.move.pos = [a.move.pos[0], a.move.pos[1] + range, a.move.pos[2] + dz]
    foe.move.vel = [0, 0, 0]
    foe.move.yaw = -90
    foe.health = 100000
  }
  hold()
  const gun = newGun(weapon)
  gun.reserve = 90
  a.guns[1] = gun
  a.slot = 1
  return { g, a, foe, hold }
}

/** Frames between two Updates (3 Upkeeps of 4 frames, bot.cpp:65-80, bot.h:34/37). */
const UPDATE_FRAMES = 12
/** A pull is an Update frame (the full think moved its stamp) whose command holds IN_ATTACK. */
function pullTicks(g: Game, a: Player, hold: () => void, rng: Rng, skill: number, frames: number) {
  const pulls: number[] = []
  let lastFull = botMemOf(a)?.cad?.nextFull
  for (let i = 0; i < frames; i++) {
    hold()
    botThink(g, a, rng, prof(skill))
    const nf = botMemOf(a)?.cad?.nextFull
    if (nf !== lastFull && a.input.fire) pulls.push(g.tick)
    lastFull = nf
    g.step()
  }
  return pulls
}

/** For each seed: the wait set after the first shot, and the ticks until the bot's next pulling Update. */
function shots(weapon: string, range: number, skill: number, dz = 0) {
  const out: { wait: number; gap: number }[] = []
  for (let seed = 1; seed <= 8; seed++) {
    const { g, a, hold } = duel(weapon, range, dz)
    const rng = new Rng(seed)
    let first = -1
    let wait = -1
    let lastFull = botMemOf(a)?.cad?.nextFull
    for (let i = 0; i < 400; i++) {
      hold()
      botThink(g, a, rng, prof(skill))
      const nf = botMemOf(a)?.cad?.nextFull
      const update = nf !== lastFull
      lastFull = nf
      if (update && a.input.fire) {
        if (first < 0) {
          first = g.tick
          wait = (botMemOf(a)?.fireAt ?? 0) - g.tick
        } else {
          out.push({ wait, gap: g.tick - first })
          break
        }
      }
      g.step()
    }
  }
  return out
}

describe('the wait after a shot (cs_bot_weapon.cpp:119-171), observed in the trigger pulls', () => {
  it('a pistol at skill 0.76 rapid fires: no wait, the next pulling Update is one Update period later (SUPERSEDED: within two ticks)', () => {
    const d = shots('usp', 600, 0.76)
    expect(d.length).toBe(8)
    for (const x of d) {
      expect(x.wait).toBe(0)
      expect(x.gap).toBe(UPDATE_FRAMES)
    }
  })
  it('a pistol at skill 0.75 waits 5 to 30 ticks', () => {
    const d = shots('usp', 600, 0.75)
    expect(d.length).toBe(8)
    for (const x of d) {
      expect(x.wait).toBeGreaterThanOrEqual(5)
      expect(x.wait).toBeLessThanOrEqual(30)
      expect(x.gap).toBeGreaterThan(x.wait)
      expect(x.gap).toBeLessThanOrEqual(x.wait + UPDATE_FRAMES)
    }
    expect(Math.max(...d.map((x) => x.wait))).toBeGreaterThan(Math.min(...d.map((x) => x.wait)))
  })
  it('a rifle at skill 0.6 waits 20 to 60 ticks beyond 800u, none inside 400u', () => {
    const far = shots('m4a1', 900, 0.6)
    expect(far.length).toBe(8)
    for (const x of far) {
      expect(x.wait).toBeGreaterThanOrEqual(20)
      expect(x.wait).toBeLessThanOrEqual(60)
      expect(x.gap).toBeGreaterThan(x.wait)
      // Beyond 800u the aim gate also has to hold at the Update that follows the wait, so the pull can come later than wait + one period.
    }
    for (const x of shots('m4a1', 300, 0.6)) {
      expect(x.wait).toBe(0)
      expect(x.gap).toBe(UPDATE_FRAMES)
    }
  })
  it('an AWP bot beyond 800u waits 5 to 40 ticks, not the slow-class 20 to 60', () => {
    const d = shots('awp', 900, 0.6)
    expect(d.length).toBeGreaterThan(0)
    for (const x of d) {
      expect(x.wait).toBeGreaterThanOrEqual(5)
      expect(x.wait).toBeLessThanOrEqual(40)
    }
  })
  it('an m249 bot at skill 0.9 beyond 800u sprays: no wait', () => {
    const d = shots('m249', 900, 0.9)
    expect(d.length).toBe(8)
    for (const x of d) {
      expect(x.wait).toBe(0)
      expect(x.gap).toBe(UPDATE_FRAMES)
    }
  })
  it('the range is flat: 395u across and 100u up (407u in 3D) still sprays, 405u across does not', () => {
    for (const x of shots('m4a1', 395, 0.6, 100)) expect(x.wait).toBe(0)
    for (const x of shots('m4a1', 405, 0.6, 100)) expect(x.wait).toBeGreaterThan(0)
  })
  it('800u across and 100u up (806u in 3D) is still a short burst, 801u across is the slow class', () => {
    for (const x of shots('m4a1', 795, 0.6, 100)) expect(x.wait).toBeLessThanOrEqual(40)
    for (const x of shots('m4a1', 805, 0.6, 100)) expect(x.wait).toBeGreaterThanOrEqual(20)
  })
})

describe('the safe-time knife', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  const slotAt = (skill: number) => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', true)
    g.step()
    g.freezeUntilTick = 1000
    g.phase = 'live'
    g.tick = 1010
    const a = g.players.get(1) as Player
    a.guns[1] = newGun('m4a1')
    a.slot = 1
    botThink(g, a, new Rng(1), prof(skill))
    return a.input.slot
  }
  it('skill 0.34 takes the knife (slot 3) in safe time, skill 0.33 keeps its weapon', () => {
    expect(slotAt(0.34)).toBe(3)
    expect(slotAt(0.33)).not.toBe(3)
  })
})

describe('the wait is enforced, strictly (time > timestamp), at Update frames', () => {
  for (const extra of [25, 26]) {
    it(`fireAt ${extra} ticks out: no pulling Update up to it, the first one within an Update period after`, () => {
      const { g, a, hold } = duel('m4a1', 900)
      const rng = new Rng(2)
      let started = false
      let lastFull = botMemOf(a)?.cad?.nextFull
      for (let i = 0; i < 300 && !started; i++) {
        hold()
        botThink(g, a, rng, prof(0.6))
        const nf = botMemOf(a)?.cad?.nextFull
        if (nf !== lastFull && a.input.fire) started = true
        lastFull = nf
        if (!started) g.step()
      }
      expect(started).toBe(true)
      const m = botMemOf(a)
      if (!m) throw new Error('no mem')
      const at = g.tick + extra
      m.fireAt = at
      const pulls = pullTicks(g, a, hold, rng, 0.6, 60).map((t) => t - at)
      expect(pulls.length).toBeGreaterThan(0)
      expect(Math.min(...pulls)).toBeGreaterThanOrEqual(1)
      // SUPERSEDED: was first pull <= 2 ticks after (decisions every tick). Decisions are Update frames (12 apart).
      expect(Math.min(...pulls)).toBeLessThanOrEqual(UPDATE_FRAMES)
    })
  }
  it('a rifle holds IN_ATTACK through the Update period (SUPERSEDED: toggled every tick); only a pistol at skill > 0.75 toggles, once per Upkeep', () => {
    const run = (weapon: string, skill: number) => {
      const { g, a, hold } = duel(weapon, 300)
      const rng = new Rng(3)
      const seq: boolean[] = []
      for (let i = 0; i < 120; i++) {
        hold()
        botThink(g, a, rng, prof(skill))
        seq.push(a.input.fire)
        g.step()
      }
      let flips = 0
      for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) flips++
      const first = seq.indexOf(true)
      const last = seq.lastIndexOf(true)
      const runs: number[] = []
      let len = 0
      for (const f of seq) {
        if (f) len++
        else if (len) {
          runs.push(len)
          len = 0
        }
      }
      if (len) runs.push(len)
      return { flips, span: last - first + 1, runs }
    }
    // A hold persists across Upkeeps until the next Update's ResetCommand (bot.cpp:77-80), so a rifle fires one unbroken run that is a whole
    // number of Update periods. SUPERSEDED: flips <= 1 over 120 ticks (counted the end of the hold as a toggle).
    const rifle = run('m4a1', 0.6)
    expect(rifle.runs.length).toBe(1)
    expect((rifle.runs[0] as number) % UPDATE_FRAMES).toBe(0)
    // Source order per Upkeep (bot.cpp:65-80): Upkeep toggles (cs_bot_update.cpp:37-38), then on the Update frame ResetCommand and Update; the attack state
    // StopRapidFire (cs_bot_attack.cpp:160), the pistol re-arms (cs_bot_weapon.cpp:134) and PrimaryAttack sets IN_ATTACK. This pins the button state, not the toggle count.
    // A pistol at skill > 0.75 XORs IN_ATTACK on every Upkeep while rapid-fire is on (cs_bot_update.cpp:37-38, TogglePrimaryAttack bot.cpp:194).
    // Upkeeps are 4 frames apart, so a 12-frame Update period holds 3 toggles, but the Update frame is nested in the Upkeep and runs after its
    // toggle: ResetCommand then PrimaryAttack set IN_ATTACK back on (bot.cpp:77-80, cs_bot_weapon.cpp:119-134), so the toggle on the Update
    // frame is overwritten and 2 are visible per period (off at +4, on at +8). Over N firing Updates that is 2 per Update, plus the rise at the
    // first and the fall after the last: flips = 2N + 2 (observed span 48 = 4 Updates, 10 flips, runs 4/8/8/8/4).
    // SUPERSEDED: 15 to 30 flips over 120 ticks (a rate pin from the every-tick model). The firing span here is 4 Updates, so the exact count replaces it.
    const pistol = run('usp', 0.76)
    expect(pistol.span % UPDATE_FRAMES).toBe(0)
    expect(pistol.flips).toBe(2 * (pistol.span / UPDATE_FRAMES) + 2)
    expect(pistol.runs.length).toBeGreaterThan(rifle.runs.length)
  })
})

describe('an engaged bot pushing into a teammate steps aside (body-block unstick covers the attack band)', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('a bot holding the range band at 900u with a teammate 30u ahead enters the sidestep in some seeds, within 100 ticks', () => {
    let stepped = 0
    for (let seed = 1; seed <= 12; seed++) {
      const { g, a, hold } = duel('usp', 900)
      g.addPlayer(7, 'm', 'T', false)
      const mate = g.players.get(7) as Player
      mate.alive = true
      mate.health = 100
      const rng = new Rng(seed)
      for (let i = 0; i < 100; i++) {
        hold()
        mate.move.pos = [a.move.pos[0], a.move.pos[1] + 30, a.move.pos[2]]
        mate.move.vel = [0, 0, 0]
        botThink(g, a, rng, prof(0.5))
        if (botMemOf(a)?.jam.phase === 'side') {
          stepped++
          break
        }
        g.step()
      }
    }
    expect(stepped).toBeGreaterThan(2)
  })
})

describe('enemy-death awareness (spec 010 B2b): the bot keeps engaging the body for 1 - skill seconds', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  /** Engaged flags for the ticks after the foe dies, first think after death is tick 0. */
  function afterDeath(skill: number, n: number) {
    const { g, a, foe, hold } = duel('usp', 600)
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      botThink(g, a, rng, prof(skill))
      g.step()
    }
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    foe.alive = false
    foe.health = 0
    // Put the view on the body (the foe is held dead ahead at yaw 90): the aim gate is what matters here, not a
    // half-finished turn from the fight.
    a.move.yaw = 90
    a.input.cmd = { ...a.input.cmd, yaw: 90, pitch: 0 }
    const fm = botMemOf(a)
    if (fm) fm.fireAt = -1 // take the B4 wait between shots out of this test: the aim gate is what matters here
    const out: { engaged: boolean; fire: boolean }[] = []
    for (let i = 0; i < n; i++) {
      botThink(g, a, rng, prof(skill))
      out.push({ engaged: botMemOf(a)?.wasEngaging === true, fire: a.input.fire })
      g.step()
    }
    return out
  }
  it('skill 0.5: engaged through 50 ticks after the first think that sees him dead, not at 51', () => {
    const o = afterDeath(0.5, 60)
    for (let i = 0; i <= 50; i++) expect(o[i]?.engaged).toBe(true)
    for (let i = 51; i < 60; i++) expect(o[i]?.engaged).toBe(false)
  })
  it('skill 0.75: through 25 ticks, not at 26; it fires at the body while engaged', () => {
    const o = afterDeath(0.75, 40)
    for (let i = 0; i <= 25; i++) expect(o[i]?.engaged).toBe(true)
    for (let i = 26; i < 40; i++) expect(o[i]?.engaged).toBe(false)
    expect(o.slice(0, 26).some((x) => x.fire)).toBe(true)
    expect(o.slice(26).some((x) => x.fire)).toBe(false)
  })
  it('the view turns onto the body while it overshoots (the corpse is the aim target)', () => {
    const { g, a, foe, hold } = duel('usp', 600)
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      botThink(g, a, rng, prof(0.5))
      g.step()
    }
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    foe.alive = false
    foe.health = 0
    const m = botMemOf(a)
    if (m) m.fireAt = -1
    // Face 90 degrees off the body: the overshoot aim must swing the view onto it.
    a.move.yaw = 0
    a.input.cmd = { ...a.input.cmd, yaw: 0, pitch: 0 }
    const yaws: number[] = []
    for (let i = 0; i < 45; i++) {
      botThink(g, a, rng, prof(0.5))
      yaws.push(a.input.cmd.yaw)
      g.step()
    }
    // The body is dead ahead at yaw 90; the turn is 1.2 deg/tick at skill 0.5, so 45 ticks close it to under 40 off.
    const last = yaws[yaws.length - 1] as number
    expect(Math.abs(((((last - 90 + 180) % 360) + 360) % 360) - 180)).toBeLessThan(40)
  })
})

describe('a live enemy in view beats the body', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('with a second enemy in view when the first dies, the bot is fighting the second at once', () => {
    const { g, a, foe, hold } = duel('usp', 600)
    g.addPlayer(8, 'c', 'CT', false)
    const two = g.players.get(8) as Player
    two.alive = true
    two.health = 100000
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      two.move.pos = [a.move.pos[0] + 40, a.move.pos[1] + 800, a.move.pos[2]]
      two.move.vel = [0, 0, 0]
      botThink(g, a, rng, prof(0.5))
      g.step()
    }
    foe.alive = false
    foe.health = 0
    two.move.pos = [a.move.pos[0] + 40, a.move.pos[1] + 800, a.move.pos[2]]
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.lastFoe).toBe(two)
  })
})

describe('a body is only engaged while the fight is on', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('a bot that was not fighting does not start engaging a dead lastFoe in view', () => {
    const { g, a, foe, hold } = duel('usp', 600)
    const rng = new Rng(4)
    hold()
    botThink(g, a, rng, prof(0.5))
    const m = botMemOf(a)
    if (!m) throw new Error('no mem')
    foe.alive = false
    foe.health = 0
    m.lastFoe = foe
    m.foeDiedAt = -1
    m.wasEngaging = false
    m.fightSince = -1
    m.lastEngaged = -1000
    botThink(g, a, rng, prof(0.5))
    expect(m.wasEngaging).toBe(false)
  })
})

describe('the corpse stays the enemy through the whole window (m_enemy, cs_bot_update.cpp:428-465)', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('a blocked line drops only the shots: a line that returns inside the window re-acquires the body', () => {
    const { g, a, foe, hold } = duel('usp', 600)
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      botThink(g, a, rng, prof(0.5))
      g.step()
    }
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    // A wall across the whole map on the y plane halfway to the body.
    const orig = g.map.world
    const wallY = (a.move.pos[1] + foe.move.pos[1]) / 2
    const walled = {
      raycast: (o: [number, number, number], d: [number, number, number], maxDist: number) => {
        if (Math.abs(d[1]) > 1e-9) {
          const t = (wallY - o[1]) / d[1]
          if (t >= 0 && t <= maxDist) return t
        }
        return orig.raycast(o, d, maxDist)
      },
    }
    foe.alive = false
    foe.health = 0
    g.map.world = walled
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.wasEngaging).toBe(false) // no shots through the wall
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.wasEngaging).toBe(false)
    // The wall comes down inside the window: the body is its enemy again.
    g.map.world = orig
    botThink(g, a, rng, prof(0.5))
    const m = botMemOf(a)
    expect(m?.wasEngaging).toBe(true)
    expect(m?.lastFoe).toBe(foe)
  })
})

describe('a wall between the bot and the body hides the body', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  it('the bot does not keep engaging a body its line to the body is blocked from', () => {
    const { g, a, foe, hold } = duel('usp', 600)
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      botThink(g, a, rng, prof(0.5))
      g.step()
    }
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    // A wall across the whole map on the y plane halfway to the body.
    const orig = g.map.world
    const wallY = (a.move.pos[1] + foe.move.pos[1]) / 2
    g.map.world = {
      raycast: (o, d, maxDist) => {
        if (Math.abs(d[1]) > 1e-9) {
          const t = (wallY - o[1]) / d[1]
          if (t >= 0 && t <= maxDist) return t
        }
        return orig.raycast(o, d, maxDist)
      },
    }
    foe.alive = false
    foe.health = 0
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.wasEngaging).toBe(false)
  })
})

describe('enemy-death awareness pins', () => {
  // Logic breadth: every tick is a full Update (test seam). The headline behavior also runs through the real cadence in the last describe.
  beforeEach(() => cadenceEveryFrame())
  afterEach(() => cadenceReset())
  /** Engage for 80 ticks, then kill the foe and hand back the running fixture. */
  function killed(skill: number, weapon = 'usp', range = 600) {
    const { g, a, foe, hold } = duel(weapon, range)
    const rng = new Rng(4)
    for (let i = 0; i < 80; i++) {
      hold()
      botThink(g, a, rng, prof(skill))
      g.step()
    }
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    foe.alive = false
    foe.health = 0
    return { g, a, foe, rng, skill }
  }
  it('a second death restarts the window: the stamp resets while the foe is alive again', () => {
    const { g, a, foe, rng } = killed(0.5)
    const t0 = g.tick
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.foeDiedAt).toBe(t0)
    foe.alive = true
    foe.health = 100000
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.foeDiedAt).toBe(-1)
    foe.alive = false
    foe.health = 0
    g.tick = t0 + 10
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.foeDiedAt).toBe(t0 + 10)
    // 45 ticks after the second death (0.45 < 0.5 s): still overshooting. From the first death it would be over.
    g.tick = t0 + 55
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.wasEngaging).toBe(true)
  })
  it('a death stamped at tick 0 stays stamped (the guard is < 0): aware at 101 at skill 0, not at 100', () => {
    const { g, a, rng } = killed(0)
    g.tick = 0
    botThink(g, a, rng, prof(0))
    expect(botMemOf(a)?.foeDiedAt).toBe(0)
    g.tick = 100
    botThink(g, a, rng, prof(0))
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    g.tick = 101
    botThink(g, a, rng, prof(0))
    expect(botMemOf(a)?.wasEngaging).toBe(false)
  })
  it('the LOS slack is 1u: a wall 0.5u short of the body still shows it, 1.5u short hides it', () => {
    for (const [short, want] of [
      [0.5, true],
      [1.5, false],
    ] as const) {
      const { g, a, foe, rng } = killed(0.5)
      const orig = g.map.world
      const eye = g.eyePos(a)
      const tx = foe.move.pos[0] - eye[0]
      const ty = foe.move.pos[1] - eye[1]
      const tz = foe.move.pos[2] + 48 - eye[2]
      const d = Math.hypot(tx, ty, tz)
      const r = d - short
      g.map.world = {
        // A shell around the bot at radius r from its eye: rays from the eye stop there.
        raycast: (o, dir, maxDist) =>
          o[0] === eye[0] && o[1] === eye[1] && o[2] === eye[2] && maxDist > r
            ? Math.min(r, orig.raycast(o, dir, maxDist))
            : orig.raycast(o, dir, maxDist),
      }
      botThink(g, a, rng, prof(0.5))
      expect(botMemOf(a)?.wasEngaging).toBe(want)
    }
  })
  it('the overshoot ray aims at the body plus 48 z', () => {
    const { g, a, foe, rng } = killed(0.5)
    const orig = g.map.world
    const rays: { o: number[]; d: number[]; maxDist: number }[] = []
    g.map.world = {
      raycast: (o, d, maxDist) => {
        rays.push({ o: [...o], d: [...d], maxDist })
        return orig.raycast(o, d, maxDist)
      },
    }
    botThink(g, a, rng, prof(0.5))
    expect(botMemOf(a)?.wasEngaging).toBe(true)
    const hit = rays.some((r) => {
      const ex = r.o[0] + r.d[0] * r.maxDist
      const ey = r.o[1] + r.d[1] * r.maxDist
      const ez = r.o[2] + r.d[2] * r.maxDist
      return (
        Math.abs(ex - foe.move.pos[0]) < 0.01 &&
        Math.abs(ey - foe.move.pos[1]) < 0.01 &&
        Math.abs(ez - (foe.move.pos[2] + 48)) < 0.01
      )
    })
    expect(hit).toBe(true)
  })
  it('a knife bot swings at the body only in knife reach (bestD is the body distance)', () => {
    const near = killed(0.5, 'knife', 50)
    near.a.guns[3] = near.a.guns[1] as never
    const nm = botMemOf(near.a)
    if (nm) nm.fireAt = -1
    near.a.move.yaw = 90
    near.a.input.cmd = { ...near.a.input.cmd, yaw: 90 }
    let fireNear = false
    for (let i = 0; i < 30; i++) {
      ;(near.g.players.get(2) as Player).move.yaw = -90 // the prey faces the bot (the backstab branch is not under test)
      botThink(near.g, near.a, near.rng, prof(0.5))
      if (near.a.input.fire) fireNear = true
      near.g.step()
    }
    expect(fireNear).toBe(true)
    const far = killed(0.5, 'knife', 600)
    far.a.guns[3] = far.a.guns[1] as never
    const fm = botMemOf(far.a)
    if (fm) fm.fireAt = -1
    far.a.move.yaw = 90
    far.a.input.cmd = { ...far.a.input.cmd, yaw: 90 }
    let fireFar = false
    for (let i = 0; i < 30; i++) {
      ;(far.g.players.get(2) as Player).move.yaw = -90 // the prey faces the bot (the backstab branch is not under test)
      botThink(far.g, far.a, far.rng, prof(0.5))
      if (far.a.input.fire) fireFar = true
      far.g.step()
    }
    expect(fireFar).toBe(false)
  })
})

// Row 1.213: the aim gate is range dependent (cs_bot_weapon.cpp:61-79, onTargetGate in botfire.ts). The yaw error is read here
// against the foe's origin, not the aim spot, so each bound is the source tolerance atan(32/range) plus the spot's sideways
// offset on the body (up to ~16u) and the lead, rounded up: 400u 4.57 -> 6.5, 800u 2.29 -> 3.0, 1200u 1.53 -> 2.8. The old
// fixed 4 + (1 - skill) * 6 deg (7 at skill 0.5) fired up to 8.6 / 7.8 / 5.9 deg off at those ranges (measured before the change).
describe('the aim gate narrows with range (row 1.213)', () => {
  const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
  // The aim gate (cs_bot_weapon.cpp:61-79) bounds the view error to the AIM SPOT (held between Upkeep frames, plus the lead), not to the
  // foe origin. SUPERSEDED: the old pin bounded the error to the foe origin with literals 6.5 / 3.0 / 2.8 deg measured per-tick.
  // Both bounds below are derived before running, per range r (the foe is level, still, and exactly r away in 2D):
  //  gate: err(view, held aim spot + lead + aim offset) <= atan(32 / r)                       [half width 2 x HalfHumanWidth, :61-79]
  //  foe:  err(view, foe origin) <= atan(32 / r) + atan(maxAimOffset / r) + atan(spotDrift / r)
  //   maxAimOffset: SetAimOffset (cs_bot_weapon.cpp:179-211) draws each axis in +-error, error = maxOffset x (1 - accuracy), maxOffset =
  //     range x (fov / default fov = 1) x 0.1, accuracy >= skill 0.5 (focus only raises it), so error <= 0.05 r per axis; the offset eases
  //     toward the goal by 0.1 per call (:224-231) so it never exceeds the goal. The yaw sees x and y: 0.05 r x sqrt(2).
  //   spotDrift: the foe is still (speed 0) and skill 0.5 has no lead (lead needs skill > 0.5), so 0.
  //   Hand values: the offset term is atan(0.05 x sqrt(2)) = 4.04 deg at every range (offset scales with range). Gate term atan(32/r):
  //   4.57 (400), 2.29 (800), 1.53 (1200). Foe bounds: 8.62, 6.34, 5.57 deg. (Rough check against the old pins 6.5/3.0/2.8: those were measured, not derived.)
  const deg = (x: number) => (Math.atan(x) * 180) / Math.PI
  it.each([400, 800, 1200])(
    'a skill 0.5 rifle at %iu fires only inside the gate cone of its held aim spot, and within the foe-origin sum bound',
    (range) => {
      const gateBound = deg(32 / range)
      const foeBound = gateBound + deg(0.05 * Math.SQRT2)
      let fires = 0
      let maxGate = 0
      let maxFoe = 0
      for (let seed = 1; seed <= 8; seed++) {
        const { g, a, foe, hold } = duel('m4a1', range)
        const rng = new Rng(seed)
        for (let i = 0; i < 600; i++) {
          hold()
          botThink(g, a, rng, prof(0.5))
          if (a.input.fire) {
            fires++
            const held = botMemOf(a)?.held
            const eye = a.move.pos
            // held.aimYaw is the yaw to the held spot + lead + the current aim offset: the point the gate reads (:61-79).
            if (held) maxGate = Math.max(maxGate, Math.abs(wrap(held.aimYaw - a.input.cmd.yaw)))
            const yaw =
              (Math.atan2(foe.move.pos[1] - eye[1], foe.move.pos[0] - eye[0]) * 180) / Math.PI
            maxFoe = Math.max(maxFoe, Math.abs(wrap(yaw - a.input.cmd.yaw)))
          }
          g.step()
        }
      }
      expect(fires).toBeGreaterThan(100)
      expect(maxGate).toBeLessThanOrEqual(gateBound)
      expect(maxFoe).toBeLessThanOrEqual(foeBound)
    },
    60000,
  )
  it('the sniper class gets the 16u half width, rifles and pistols the 32u one (1.5 deg error at 800u)', () => {
    // atan(16/800) = 1.146 deg, atan(32/800) = 2.291 deg: 1.5 deg is on target for a rifle and off target for a sniper rifle.
    expect(aimGateForClass(1.5, 800, 'sniper')).toBe(false)
    expect(aimGateForClass(1.5, 800, 'rifle')).toBe(true)
    expect(aimGateForClass(1.5, 800, 'pistol')).toBe(true)
    expect(aimGateForClass(1.5, 800, undefined)).toBe(true)
    expect(aimGateForClass(1.0, 800, 'sniper')).toBe(true)
  })

  // botThink-level pin: the class at the call site, not just the helper. At skill 1 the aim error is 0, so the residual yaw
  // error is set exactly: the view is placed `err` off the foe before each think. SUPERSEDED: it used to start `err + 1.9` off so the
  // per-tick turn limit left `err`; the view now moves only on Upkeep frames (the spring), so the residual is set directly. Formula: half 32 at 800u = atan(32/800) = 2.29 deg, half 16 = atan(16/800) = 1.15 deg,
  // so a 1.5 deg residual is on target for a rifle and off target for a sniper rifle; 0.5 deg is on target for both.
  // Eye-vs-origin and the aim spot offset are inside the range and angle (the foe is level, the spot is on the origin line at skill 1).
  // Real cadence: the Update decides on the view AFTER that frame's Upkeep (cs_bot_update.cpp:177-184 before :188+), which the spring has
  // already moved toward the held spot, so the residual the gate sees is read after botThink, not the one placed before it. The gate
  // half-angle: atan(32/800) = 2.29 deg for a rifle, atan(16/800) = 1.15 deg for a sniper rifle. Every Update that fires must be inside its class cone.
  const updates = (weapon: string, err: number) => {
    const rows: { res: number; fire: boolean }[] = []
    for (let seed = 1; seed <= 6; seed++) {
      const { g, a, foe, hold } = duel(weapon, 800)
      const rng = new Rng(seed)
      let lastFull = botMemOf(a)?.cad?.nextFull
      for (let i = 0; i < 400; i++) {
        hold()
        const toFoe =
          (Math.atan2(foe.move.pos[1] - a.move.pos[1], foe.move.pos[0] - a.move.pos[0]) * 180) /
          Math.PI
        a.input.cmd = { ...a.input.cmd, yaw: toFoe + err }
        botThink(g, a, rng, prof(1))
        const nf = botMemOf(a)?.cad?.nextFull
        if (nf !== lastFull)
          rows.push({ res: Math.abs(a.input.cmd.yaw - toFoe), fire: a.input.fire })
        lastFull = nf
        g.step()
      }
    }
    return rows
  }
  it('botThink: every firing Update has the view inside its class cone; the rifle fires in the 1.15 to 2.29 deg band, the sniper rifle never does', () => {
    const half = (h: number) => (Math.atan(h / 800) * 180) / Math.PI
    const rifle = updates('m4a1', 1.5)
    const awp = updates('awp', 1.5)
    for (const r of rifle) if (r.fire) expect(r.res).toBeLessThanOrEqual(half(32) + 0.01)
    for (const r of awp) if (r.fire) expect(r.res).toBeLessThanOrEqual(half(16) + 0.01)
    expect(rifle.filter((r) => r.fire && r.res > half(16) + 0.01).length).toBeGreaterThan(0)
  }, 60000)
})

describe('real cadence (seam off): the headline behaviors of the seam-on blocks above', () => {
  it('safe-time knife: skill 0.34 takes the knife within an Update period, skill 0.33 never does', () => {
    const slotOver = (skill: number) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      g.addPlayer(1, 'a', 'T', true)
      g.step()
      g.freezeUntilTick = 1000
      g.phase = 'live'
      g.tick = 1010
      const a = g.players.get(1) as Player
      a.guns[1] = newGun('m4a1')
      a.slot = 1
      const rng = new Rng(1)
      const slots = new Set<number>()
      for (let i = 0; i < 2 * UPDATE_FRAMES; i++) {
        botThink(g, a, rng, prof(skill))
        slots.add(a.input.slot)
        g.step()
      }
      return slots
    }
    expect(slotOver(0.34).has(3)).toBe(true)
    expect(slotOver(0.33).has(3)).toBe(false)
  })
  it('a foe in the open is engaged within a few Update periods at real cadence', () => {
    const { g, a, hold } = duel('m4a1', 600)
    const rng = new Rng(4)
    let fired = false
    for (let i = 0; i < 6 * UPDATE_FRAMES && !fired; i++) {
      hold()
      botThink(g, a, rng, prof(0.6))
      fired = a.input.fire
      g.step()
    }
    expect(fired).toBe(true)
  })
})
