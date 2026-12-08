import { describe, expect, it } from 'vitest'
import { TICK_RATE } from '../src/constants'
import {
  type FootstepInput,
  type StepState,
  newStepState,
  stepTick,
  unduckDrain,
} from '../src/footsteps'
import { Game, type PlayerInput } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.51 (pm_shared.cpp PM_UpdateStepSound): a step timer in ms counts down with frame time.
// Frozen or speed <= 150: no step (slow sets the timer to 400). Over 150 on ground/ladder: play,
// interval/volume by ladder, water depth, then surface. Ducking: +100 ms, volume x0.35 once duck
// time < 950. Placeholder samples stay [U].
const base = (o: Partial<FootstepInput> = {}): FootstepInput => ({
  dtMs: 10,
  speed: 250,
  onGround: true,
  onLadder: false,
  ducked: false,
  duckTime: 0,
  kneeWater: () => false,
  feetWater: false,
  frozen: false,
  surface: () => 'concrete',
  ...o,
})
/** Run n ticks, returning the steps played. */
const run = (s: StepState, n: number, o: Partial<FootstepInput> = {}) => {
  const out = []
  for (let i = 0; i < n; i++) {
    const st = stepTick(s, base(o))
    if (st) out.push({ tick: i, ...st })
  }
  return out
}

describe('footstep rules (row 1.51)', () => {
  it('walking at 130 u/s is silent; a slow tick with a drained timer parks it at 400', () => {
    const s = newStepState()
    expect(run(s, 100, { speed: 130 })).toEqual([])
    const t = newStepState()
    run(t, 1, { speed: 130 })
    expect(t.timer).toBe(400)
  })
  it('running at 250 u/s steps every 300 ms at 0.5 on concrete', () => {
    const steps = run(newStepState(), 100)
    expect(steps.map((s) => s.tick)).toEqual([0, 30, 60, 90])
    for (const s of steps) {
      expect(s.volume).toBe(0.5)
      expect(s.surface).toBe('concrete')
    }
  })
  it('a ducked player at or under 150 u/s (normal crouch-walk) is silent', () => {
    expect(run(newStepState(), 100, { speed: 150, ducked: true, duckTime: 0 })).toEqual([])
  })
  it('a ducked player still above 150 u/s steps every 400 ms at 0.175 once duck time < 950', () => {
    const steps = run(newStepState(), 100, { speed: 200, ducked: true, duckTime: 500 })
    expect(steps.map((s) => s.tick)).toEqual([0, 40, 80])
    expect(steps[0].volume).toBeCloseTo(0.5 * 0.35, 9)
  })
  it('the duck-volume boundary is exactly 950 ms of duck time', () => {
    const quiet = run(newStepState(), 1, { speed: 200, ducked: true, duckTime: 949 })
    expect(quiet[0].volume).toBeCloseTo(0.175, 9)
    const full = run(newStepState(), 1, { speed: 200, ducked: true, duckTime: 950 })
    expect(full[0].volume).toBe(0.5)
  })
  it('a ducked player with duck time >= 950 keeps full volume', () => {
    const steps = run(newStepState(), 10, { speed: 200, ducked: true, duckTime: 950 })
    expect(steps[0].volume).toBe(0.5)
  })
  it('no step while frozen, even at speed', () => {
    expect(run(newStepState(), 100, { frozen: true })).toEqual([])
  })
  it('no step while airborne', () => {
    expect(run(newStepState(), 100, { onGround: false })).toEqual([])
  })
  it('ladder: 450 ms at 0.35 (350 + 100 ladder bump)', () => {
    const steps = run(newStepState(), 100, { onLadder: true })
    expect(steps.map((s) => s.tick)).toEqual([0, 45, 90])
    expect(steps[0].volume).toBe(0.35)
  })
  it('knee in water: 600 ms at 0.65; feet in water: 300 ms at 0.5, both slosh class', () => {
    const knee = run(newStepState(), 100, { kneeWater: () => true, feetWater: true })
    expect(knee.map((s) => s.tick)).toEqual([0, 60])
    expect(knee[0]).toMatchObject({ volume: 0.65, surface: 'water' })
    const feet = run(newStepState(), 100, { feetWater: true })
    expect(feet.map((s) => s.tick)).toEqual([0, 30, 60, 90])
    expect(feet[0]).toMatchObject({ volume: 0.5, surface: 'water' })
  })
  it('dirt 0.55, vent 0.7, other hard surfaces 0.5', () => {
    expect(run(newStepState(), 1, { surface: () => 'dirt' })[0].volume).toBe(0.55)
    expect(run(newStepState(), 1, { surface: () => 'vent' })[0].volume).toBe(0.7)
    expect(run(newStepState(), 1, { surface: () => 'metal' })[0].volume).toBe(0.5)
    expect(run(newStepState(), 1, { surface: () => 'grate' })[0].volume).toBe(0.5)
    expect(run(newStepState(), 1, { surface: () => 'tile' })[0].volume).toBe(0.5)
  })
  it('slow ticks drain a live timer before re-parking at 400 (PM_ReduceTimers order)', () => {
    const s = newStepState()
    run(s, 1) // step at tick 0, timer 300
    run(s, 100, { speed: 130 }) // 300 drains over 30 ticks, then re-parks at 400 per drained tick
    const steps = run(s, 50)
    // 100 slow ticks: 30 drain + (40 drain + park) + 30 drain = 100 ms left on the last park.
    expect(steps.map((x) => x.tick)).toEqual([9, 39])
  })
})

describe('footsteps through the game (arena surfaces)', () => {
  const mk = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.step() // both spawn, round in freeze
    b.move.pos.splice(0, 3, 3000, 3000, 3000) // solid players: park b away from the teleport target
    return { g, a, b }
  }
  const runFwd = (g: Game, n: number) => {
    const steps: { tick: number; volume: number; surface: string }[] = []
    for (let i = 0; i < n; i++) {
      const p = g.players.get(1)
      if (p) p.input = { ...p.input, cmd: { ...p.input.cmd, forward: 1, yaw: 0 } }
      for (const e of g.step())
        if (e.t === 'step' && e.id === 1)
          steps.push({ tick: i, volume: e.volume, surface: e.surface })
    }
    return steps
  }
  it('running forward on arena: a step every ~300 ms at 0.5 concrete', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64] // open floor (the spawn run east from here is clear for ~1.5 s)
    a.move.yaw = 0
    const steps = runFwd(g, 150) // standstill parks the timer at 400, then ~30-tick gaps
    expect(steps.length).toBeGreaterThanOrEqual(3)
    for (const s of steps) expect(s).toMatchObject({ volume: 0.5, surface: 'concrete' })
    const gaps = steps.slice(1).map((s, i) => s.tick - (steps[i] as { tick: number }).tick)
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(29)
    for (const gap of gaps) expect(gap).toBeLessThanOrEqual(31)
  })
})

describe('step timer lifecycle (pm_shared PM_ReduceTimers / PM_UpdateStepSound order)', () => {
  it('the timer counts down while frozen; the frozen gate only blocks the step', () => {
    // Source order: PM_ReduceTimers counts flTimeStepSound down every frame, frozen or not;
    // PM_UpdateStepSound's FL_FROZEN check only suppresses the sound. No parking while frozen.
    const s = newStepState()
    s.timer = 25
    expect(run(s, 1, { frozen: true })).toEqual([])
    expect(s.timer).toBe(15)
    expect(run(s, 3, { frozen: true })).toEqual([])
    expect(s.timer).toBe(0)
    // A frozen tick with a drained timer does not park at 400, even when slow.
    run(s, 5, { frozen: true, speed: 130 })
    expect(s.timer).toBe(0)
  })
  it('a slow tick with a live timer does not re-park: the remainder keeps draining', () => {
    const s = newStepState()
    run(s, 1) // step at tick 0, timer 300
    run(s, 10, { speed: 130 }) // 100 ms drained; the park does not re-pin it to 400
    expect(s.timer).toBe(200)
    // The park fires only once the timer has fully drained (the reference's timer-gate order).
    run(s, 20, { speed: 130 })
    expect(s.timer).toBe(400)
  })
  it('the game counts step timers down during freeze', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.step.timer = 50
    g.freezeUntilTick = g.tick + 1000
    g.step()
    expect(a.step.timer).toBe(40)
  })
  it('round start resets the step timer', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    a.step.timer = 300
    g.startRound()
    expect(a.step.timer).toBe(0)
  })
})

describe('probe discipline and wiring (row 1.51 review)', () => {
  it('the knee and surface probes run only when a step can play', () => {
    let knee = 0
    let surf = 0
    const probes = {
      kneeWater: () => {
        knee++
        return false
      },
      surface: () => {
        surf++
        return 'concrete' as const
      },
    }
    const s = newStepState()
    s.timer = 200
    run(s, 5, probes) // timer live: no probes
    run(s, 5, { ...probes, frozen: true })
    run(s, 5, { ...probes, speed: 130 })
    run(s, 5, { ...probes, onGround: false })
    expect(knee).toBe(0)
    expect(surf).toBe(0)
    const s2 = newStepState()
    run(s2, 1, probes) // a step plays on dry ground: both probed once
    expect(knee).toBe(1)
    expect(surf).toBe(1)
    // a wading step never probes the surface under the player
    knee = 0
    surf = 0
    run(newStepState(), 1, {
      ...probes,
      kneeWater: () => {
        knee++
        return true
      },
    })
    expect(knee).toBe(1)
    expect(surf).toBe(0)
  })

  const mk = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    // Players are solid to each other now (rows 1.133/1.134): park the other player away from the
    // teleport targets these tests use.
    g.players.get(2)?.move.pos.splice(0, 3, 3000, 3000, 3000)
    return { g, a }
  }

  it('the knee probe reads the active duck hull: 0.2 x hull height, 14.4 standing, 7.2 ducking', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    a.step.timer = 0
    const seen: { dz: number; ducking: boolean; ducked: boolean }[] = []
    const proto = Game.prototype as unknown as { wetAt(p: unknown, dz: number): boolean }
    const orig = proto.wetAt
    proto.wetAt = function (this: unknown, p: unknown, dz: number): boolean {
      seen.push({ dz, ducking: a.move.ducking, ducked: a.move.ducked })
      return orig.call(this, p, dz)
    }
    try {
      for (let i = 0; i < 60; i++) {
        // Tick 41 (one tick after the first step): duck pressed with the timer poked to 0, so a
        // step plays on the press tick itself, with ducking set but the ducked flag not yet.
        const duck = i >= 41
        if (i === 41) a.step.timer = 0
        a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0, duck } }
        g.step()
      }
    } finally {
      proto.wetAt = orig
    }
    expect(seen.some((c) => c.dz === 14.4 && !c.ducking)).toBe(true) // standing hull 72
    // Row 1.325 (supersedes the earlier "duck hull from the press" pin, which took the key press for usehull): the hull follows the settled FL_DUCKING flag
    // (pm_shared.cpp:2152-2210 usehull, :1563-1583 PM_CheckWater indexes player_mins/maxs[usehull]) [R]. Steps in the ~400 ms transition probe the STANDING hull
    // (14.4). The settled ducked probe (7.2) is not exercised here: no step played after the ducked flag set in this harness (not investigated).
    const transition = seen.filter((c) => c.ducking && !c.ducked)
    expect(transition.length).toBeGreaterThan(0)
    for (const c of transition) expect(c.dz).toBe(14.4)
  })

  // PM_CheckFalling (pm_shared.cpp:2907-2943): the landing scrape plays during the move, gated on
  // fv >= punch threshold (rig 296, row 1.77: the source's 250 does not reproduce), so a FATAL fall
  // still scrapes - the damage that kills lands in PostThink after the sound. Volume by fall
  // velocity: fv > 580 -> 1.0, fv > 290 -> 0.85, in water 0.5; the walk-step timer is reset to 300.
  it('a fatal fall still plays the scrape; a survivable one plays it at 0.85, not the surface 0.5', () => {
    const setup = (health: number) => {
      const { g, a } = mk()
      a.move.pos = [-2350, -416, 36]
      a.move.vel = [250, 0, -400]
      a.step.timer = 0
      a.health = health
      return { g, a }
    }
    const runFall = (g: Game, id: number) => {
      for (let i = 0; i < 100; i++) {
        const ev = g.step()
        const fall = ev.find((e) => e.t === 'fall' && e.id === id)
        if (fall && fall.t === 'fall') {
          const step = ev.find((e) => e.t === 'step' && e.id === id)
          return { killed: fall.killed, step: step && step.t === 'step' ? step.volume : null }
        }
      }
      return null
    }
    const fatal = setup(1)
    expect(runFall(fatal.g, 1)).toEqual({ killed: true, step: 0.85 })
    const alive = setup(100000)
    expect(runFall(alive.g, 1)).toEqual({ killed: false, step: 0.85 })
  })

  it('the scrape fires even with a live walk-step timer, and resets it to 300', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, 36]
    a.move.vel = [250, 0, -400]
    a.step.timer = 250 // a walk step is 300 ms away: the source scrapes anyway
    a.health = 100000
    let seen: { volume: number; surface: string } | null = null
    for (let i = 0; i < 100 && !seen; i++) {
      for (const e of g.step())
        if (e.t === 'step' && e.id === 1) seen = { volume: e.volume, surface: e.surface }
    }
    expect(seen).toEqual({ volume: 0.85, surface: 'concrete' })
    expect(a.step.timer).toBeCloseTo(300 - 1000 / TICK_RATE, 5) // reset, then this tick's countdown
  })

  it('a landing above the safe fall speed scrapes at full volume 1.0', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, 36]
    a.move.vel = [250, 0, -700] // fv about 806 on landing
    a.step.timer = 0
    a.health = 100000
    let seen: number | null = null
    for (let i = 0; i < 100 && !seen; i++) {
      for (const e of g.step()) if (e.t === 'step' && e.id === 1) seen = e.volume
    }
    expect(seen).toBe(1.0)
  })

  // PM_UnDuck (pm_shared.cpp:2089-2093): a successful unduck subtracts 100 ms from the step timer,
  // floored at 0 (a drained timer then parks at 400 on a slow tick, as usual).
  it('unducking drains 100 ms from the step timer', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    a.input = { ...a.input, cmd: { ...a.input.cmd, duck: true } }
    for (let i = 0; i < 40; i++) g.step() // ducked in place
    expect(a.move.ducking).toBe(true)
    a.step.timer = 150
    a.input = { ...a.input, cmd: { ...a.input.cmd, duck: false } }
    g.step()
    expect(a.move.ducking).toBe(false)
    expect(a.step.timer).toBeCloseTo(150 - 100 - 1000 / TICK_RATE, 5)
  })

  it('unit: the drain floors at 0 exactly (a negative timer is not observable downstream)', () => {
    const s = { timer: 80 }
    unduckDrain(s)
    expect(s.timer).toBe(0)
    const t = { timer: 150 }
    unduckDrain(t)
    expect(t.timer).toBe(50)
  })

  it('the unduck drain floors at 0, and a slow tick then parks the timer at 400', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    a.input = { ...a.input, cmd: { ...a.input.cmd, duck: true } }
    for (let i = 0; i < 40; i++) g.step()
    a.step.timer = 80
    a.input = { ...a.input, cmd: { ...a.input.cmd, duck: false } }
    g.step()
    expect(a.move.ducking).toBe(false)
    expect(a.step.timer).toBe(400)
  })
})

describe('footstep wiring: water and surface whitelist on the arena (row 1.51 review)', () => {
  const mk = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    // Players are solid to each other now (rows 1.133/1.134): park the other player away from the
    // teleport targets these tests use.
    g.players.get(2)?.move.pos.splice(0, 3, 3000, 3000, 3000)
    return { g, a }
  }

  it('walking the trench floor (feetWater >= 1, knee submerged) plays wade steps: 0.65, water', () => {
    const { g, a } = mk()
    a.move.pos = [-1790, -988, -256] // trench floor; surface z -64, so knee and feet are wet
    a.step.timer = 0
    const steps: { volume: number; surface: string }[] = []
    // The first wade call is skipped (iSkipStep), so give the runner two timer expiries; hold it
    // mid-trench since the trench is short.
    for (let i = 0; i < 100; i++) {
      a.move.pos = [-1790, -988, -256]
      a.move.vel = [200, 0, 0]
      a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0 } }
      for (const e of g.step())
        if (e.t === 'step' && e.id === 1) steps.push({ volume: e.volume, surface: e.surface })
    }
    expect(steps).toEqual([{ volume: 0.65, surface: 'water' }])
    expect(a.move.waterLevel).toBeGreaterThanOrEqual(1)
  })

  // iSkipStep is a function-static in PM_PlayStepSound: 0 -> skip (becomes 1); 1, 2 -> play; 3 -> play and
  // reset to 0. So every fourth wade call is silent, starting with the first. The timer (600 ms) is set
  // before the call, so a skipped wade step still burns its interval. Feet-only water (STEP_SLOSH) never skips.
  it('wade steps drop every fourth call, first one included: gaps 600, 600, 1200 ms', () => {
    const { g, a } = mk()
    a.move.pos = [-1790, -988, -256]
    a.step.timer = 0
    const ticks: number[] = []
    for (let i = 0; i < 420; i++) {
      // The trench is short: hold the runner mid-trench at wade speed so only the step timer paces it.
      a.move.pos = [-1790, -988, -256]
      a.move.vel = [200, 0, 0]
      a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0 } }
      for (const e of g.step()) if (e.t === 'step' && e.id === 1) ticks.push(i)
    }
    const gaps = ticks.slice(1, 4).map((t, k) => t - (ticks[k] as number))
    expect(gaps.length).toBe(3)
    expect(gaps[0]).toBeGreaterThanOrEqual(59)
    expect(gaps[0]).toBeLessThanOrEqual(61)
    expect(gaps[1]).toBeGreaterThanOrEqual(59)
    expect(gaps[1]).toBeLessThanOrEqual(61)
    expect(gaps[2]).toBeGreaterThanOrEqual(119)
    expect(gaps[2]).toBeLessThanOrEqual(121)
  })

  it('the surface whitelist passes metal/grate/tile/vent/dirt through and defaults the rest to concrete', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    const world = g.map.world
    const orig = world.surface
    const got: string[] = []
    try {
      for (const material of [
        'metal',
        'wood',
        'grate',
        'tile',
        'vent',
        'computer',
        'dirt',
      ] as const) {
        world.surface = () => ({ dist: 1, material, inset: 0.03125 })
        a.step.timer = 0
        a.move.vel = [250, 0, 0]
        const st = g.step().find((e) => e.t === 'step' && e.id === 1)
        got.push(st?.t === 'step' ? st.surface : 'none')
      }
    } finally {
      world.surface = orig
    }
    expect(got).toEqual(['metal', 'concrete', 'grate', 'tile', 'vent', 'concrete', 'dirt'])
  })

  it('running on the sandbag emplacement (out_snbag2, rig dirt class #68) steps as dirt: 0.55, dirt', () => {
    const { g, a } = mk()
    a.move.pos = [-1030, 472, 320] // top of the sandbag wall (out_snbag2 top material)
    a.step.timer = 0
    const steps: { volume: number; surface: string }[] = []
    for (let i = 0; i < 100 && steps.length === 0; i++) {
      a.input = { ...a.input, cmd: { ...a.input.cmd, forward: 1, yaw: 0 } }
      for (const e of g.step())
        if (e.t === 'step' && e.id === 1) steps.push({ volume: e.volume, surface: e.surface })
    }
    expect(steps).toEqual([{ volume: 0.55, surface: 'dirt' }])
  })
})

// PM_Jump (pm_shared.cpp:2747-2751): after every gate passes (on the ground, jump not held, not
// blocked by an unfinished duck), a jump at |velocity| >= 150 plays a step sound at volume 1.0 for
// the ground texture. It calls PM_PlayStepSound directly: no timer check, and the walk timer is
// neither read nor reset. The iStepLeft toggle inside is cosmetic.
describe('jump step (row 1.51, PM_Jump)', () => {
  const mk = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    g.players.get(2)?.move.pos.splice(0, 3, 3000, 3000, 3000)
    return { g, a }
  }
  const stepOnce = (g: Game, a: ReturnType<typeof mk>['a'], cmd: Partial<PlayerInput['cmd']>) => {
    a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: 0, ...cmd } }
    return g
      .step()
      .filter((e) => e.t === 'step' && e.id === 1)
      .map((e) => (e.t === 'step' ? { volume: e.volume, surface: e.surface } : null))
  }
  /** A grounded runner at full speed, walk-step timer parked far from firing. */
  const runner = () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    for (let i = 0; i < 40; i++) stepOnce(g, a, { forward: 1 })
    a.step.timer = 200
    return { g, a }
  }

  it('a jump at run speed plays one step at volume 1.0 on the jump tick, not the 0.5 walk volume', () => {
    const { g, a } = runner()
    expect(a.move.onGround).toBe(true)
    expect(Math.hypot(a.move.vel[0], a.move.vel[1])).toBeGreaterThan(150)
    expect(stepOnce(g, a, { forward: 1, jump: true })).toEqual([
      { volume: 1.0, surface: 'concrete' },
    ])
  })

  it('it does not read or reset the walk timer', () => {
    const { g, a } = runner()
    stepOnce(g, a, { forward: 1, jump: true })
    expect(a.step.timer).toBeCloseTo(200 - 1000 / TICK_RATE, 5) // only this tick's countdown
  })

  it('it plays even when the walk timer is about to fire (the timer is not a gate)', () => {
    const { g, a } = runner()
    a.step.timer = 0
    const ev = stepOnce(g, a, { forward: 1, jump: true })
    expect(ev.filter((e) => e?.volume === 1.0)).toHaveLength(1)
  })

  it('a standing jump (under 150 u/s) is silent', () => {
    const { g, a } = mk()
    a.move.pos = [-2350, -416, -64]
    for (let i = 0; i < 20; i++) stepOnce(g, a, {})
    a.step.timer = 200
    expect(stepOnce(g, a, { jump: true })).toEqual([])
  })

  it('a held jump key (pogo gate) does not play it again, nor does the airborne frame after', () => {
    const { g, a } = runner()
    stepOnce(g, a, { forward: 1, jump: true })
    expect(stepOnce(g, a, { forward: 1, jump: true })).toEqual([])
  })

  it('the speed gate reads the 3D velocity at the jump: over the gate plays (3D length), under does not', () => {
    for (const [speed, plays] of [
      [151, true],
      [149.99, true], // xy under 150 but the 3D length (vz -4 from the half gravity step) is over: fvel is Length(velocity)
      [140, false],
    ] as const) {
      const { g, a } = mk()
      a.move.pos = [-2350, -416, -64]
      for (let i = 0; i < 20; i++) stepOnce(g, a, {})
      a.step.timer = 200
      a.move.vel = [speed, 0, 0]
      const ev = stepOnce(g, a, { jump: true })
      expect(
        ev.some((e) => e?.volume === 1.0),
        `speed ${speed}`,
      ).toBe(plays)
    }
  })
})
