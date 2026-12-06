import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { weapon } from '@duztech/sim'
import { FireFeedback, type FireFx, type Me } from '../src/fire-feedback'
import { FirePredictor, type FireState, cycleMs, deployMs } from '../src/shot-fx'
import {
  DYING_TIME_S,
  FOLLOW_COOLDOWN_S,
  type ObsPlayer,
  Observer,
  type ObserverInput,
  SPEC_MAX_SPEED,
} from '../src/observer'
import {
  SCOPE_TOGGLE_WINDOW_MS,
  newScopeTrack,
  scopeToggleInput,
  scopeTrackReset,
  scopeTrackUpdate,
} from '../src/scope'

// Client wedge fuzz (phase 2 of Karim's wedge audit; sibling of packages/sim/test/wedge-fuzz.test.ts):
// seeded random streams over the client-side fire/scope/observer state machines, asserting none of them
// reaches a state a settled player cannot act from. Same bar as the sim side:
//  1. per-tick invariants (no fire fx while dead/frozen/reloading/in deploy, knife cadence, scope sound
//     only on own toggles, observer target validity / speed bound / finite state);
//  2. stream self-coverage pins with a-priori floors, fixed before the first run (a vacuous stream must
//     fail): predictor shots > 500, weapon changes > 100, silencer flaps > 20, frozen ticks > 500,
//     dead spells > 10, reload episodes > 30, knife ticks > 1000; feedback fire-fx > 300, knife swings
//     > 50, stabs > 10, ghost checks > 10, burst follow-ups > 20; scope own-sounds > 20, forced-silent
//     changes > 20, resets > 5; observer mode changes > 30, chase/ineye ticks > 500, target
//     acquisitions > 50, corpse drops > 0, restarts > 10;
//  3. a must-recover tail per stream: whatever it left behind, a calm player fires again within a
//     cycle, the knife swings, and the observer cycles roam -> chase -> in-eye and reacquires a target.
// Proven-red mutations (each guard broken, fuzz red, restored; run 2026-12-06, results in the PR body):
//  - shot-fx: frozen removed from the fire gate -> no-fx-while-frozen red
//  - shot-fx: silencer-toggle lock removed -> no prediction inside the toggle window red
//  - fire-feedback: knife primary gate constant 350 -> 0 -> knife cadence red
//  - scope: own-toggle window check removed -> forced-unscope-stays-silent red
//  - observer: DEAD_TARGET_DROP_S 2 -> 0 -> follow target outlives the corpse window red
//  - shot-fx (directed anchor): per-weapon fire locks reverted to one shared lock -> directed
//    USP silencer-lock-survives-redeploy test red (the regression this branch fixes)
const WEAPONS = ['m4a1', 'awp', 'usp', 'glock18', 'knife'] as const

const mulberry32 = (seed: number) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

interface StreamMe {
  alive: boolean
  weapon: string
  ammo: number
  reloading: boolean
  silenced: boolean
  burst: boolean
  frozen: boolean
}

const magOf = (id: string) => weapon(id).mag

describe('client wedge fuzz: FirePredictor random streams', () => {
  const cov = {
    shots: 0,
    weaponChanges: 0,
    silFlaps: 0,
    frozenTicks: 0,
    deadSpells: 0,
    reloadEpisodes: 0,
    knifeTicks: 0,
  }
  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: invariants hold and a calm player fires after the stream`, () => {
      const rng = mulberry32(seed * 7001)
      const p = new FirePredictor()
      const me: StreamMe = {
        alive: true,
        weapon: 'm4a1',
        ammo: magOf('m4a1'),
        reloading: false,
        silenced: false,
        burst: false,
        frozen: false,
      }
      let now = 0
      let firing = false
      let reloadUntil = -1
      let frozenUntil = -1
      let deadUntil = -1
      let weaponChangeAt = -Infinity
      // Per-weapon silencer state, as the server reports it: the flag and the toggle lock live
      // on each GunState, so a switch away and back restores them (death spawns fresh guns).
      const flapAt = new Map<string, number>()
      const silByWeapon = new Map<string, boolean>()
      const TICKS = 5000
      for (let i = 0; i < TICKS; i++) {
        now += 10 + rng() * 20
        if (rng() < 0.08) firing = !firing
        const pressed = firing && rng() < 0.5
        // state machine the server would produce
        if (me.alive) {
          if (rng() < 0.005) {
            const next = WEAPONS[Math.floor(rng() * WEAPONS.length)] ?? 'm4a1'
            if (next !== me.weapon) {
              me.weapon = next
              me.ammo = magOf(next) || -1
              me.burst = next === 'glock18' && rng() < 0.5
              me.silenced = silByWeapon.get(next) ?? false
              me.reloading = false
              reloadUntil = -1
              weaponChangeAt = now
              cov.weaponChanges++
            }
          }
          // No same-tick switch+toggle: the sim's deploy gate refuses secondary attack until
          // deployMs after a switch, so a flap can only arrive on a settled gun.
          if (
            weapon(me.weapon).silencer &&
            now - weaponChangeAt > deployMs(me.weapon) &&
            rng() < 0.01
          ) {
            me.silenced = !me.silenced
            silByWeapon.set(me.weapon, me.silenced)
            flapAt.set(me.weapon, now)
            cov.silFlaps++
          }
          if (
            !me.reloading &&
            me.weapon !== 'knife' &&
            me.ammo < magOf(me.weapon) &&
            rng() < 0.004
          ) {
            me.reloading = true
            reloadUntil = now + (weapon(me.weapon).reload ?? 2) * 1000
            cov.reloadEpisodes++
          }
          if (me.reloading && now >= reloadUntil) {
            me.reloading = false
            me.ammo = magOf(me.weapon)
          }
          if (!me.frozen && rng() < 0.005) {
            me.frozen = true
            frozenUntil = now + 300 + rng() * 500
          }
          if (me.frozen && now >= frozenUntil) me.frozen = false
          if (rng() < 0.002) {
            me.alive = false
            deadUntil = now + 1500 + rng() * 1500
            cov.deadSpells++
          }
        } else if (now >= deadUntil) {
          me.alive = true
          me.reloading = false
          me.ammo = magOf(me.weapon) || -1
          me.silenced = false // a fresh gun spawns unsilenced
          silByWeapon.clear()
          flapAt.clear()
          weaponChangeAt = now // respawn redeploys
        }
        // the call under test
        const state: FireState = { ...me }
        const predicted = p.predict(
          now,
          firing,
          pressed,
          me.alive ? state : { ...state, alive: false },
          me.frozen,
        )
        if (me.weapon === 'knife') cov.knifeTicks++
        if (me.frozen) cov.frozenTicks++
        // invariants
        if (predicted) {
          cov.shots++
          p.takeFollowUps()
          expect(me.alive, `t${i}: predicted while dead`).toBe(true)
          expect(me.frozen, `t${i}: predicted while frozen`).toBe(false)
          expect(me.reloading, `t${i}: predicted mid-reload`).toBe(false)
          expect(me.weapon, `t${i}: predicted a knife shot`).not.toBe('knife')
          expect(
            now - weaponChangeAt,
            `t${i}: predicted inside the deploy gate`,
          ).toBeGreaterThanOrEqual(deployMs(me.weapon))
          const toggle = weapon(me.weapon).silencer?.toggleSeconds
          // The lock holds across weapon switches too: sim switchSlot does not clear the gun's
          // nextFireTick, and the predictor's per-weapon locks mirror that (shot-fx.ts).
          const flapped = flapAt.get(me.weapon) ?? -Infinity
          if (toggle)
            expect(
              now - flapped,
              `t${i}: predicted inside the silencer lock`,
            ).toBeGreaterThanOrEqual(toggle * 1000)
          me.ammo-- // the server consumes the round
        }
      }
      // must-recover tail: calm state, then a press must predict within one cycle
      const w = 'm4a1'
      let t = now + 5000 // past every lock the stream armed
      // Calm settle first: a silenced flag left over from the stream reads as a toggle on the
      // fresh state, and that toggle lock (3.13 s max) must itself expire before the press.
      p.predict(
        t,
        false,
        false,
        { alive: true, weapon: w, ammo: 30, reloading: false, silenced: false, burst: false },
        false,
      )
      t += 3300
      const fired = p.predict(
        t,
        true,
        true,
        { alive: true, weapon: w, ammo: 30, reloading: false, silenced: false, burst: false },
        false,
      )
      expect(fired, 'a calm m4a1 press predicts after the stream').toBe(true)
    })
  }
  it('directed: the USP silencer-toggle lock survives a switch away and back (sim parity)', () => {
    // Sim: switchSlot does not clear the gun's nextFireTick, so the 3.13 s toggle lock still
    // bites after a holster+redeploy; the predictor's per-weapon locks mirror that. The random
    // streams essentially never produce flap -> away -> back inside one toggle window, so this
    // regression pin is directed (mutation: dropping the lock restore turns it red).
    const p = new FirePredictor()
    const usp = (silenced: boolean): FireState => ({
      alive: true,
      weapon: 'usp',
      ammo: 12,
      reloading: false,
      silenced,
      burst: false,
    })
    const knife = (): FireState => ({
      alive: true,
      weapon: 'knife',
      ammo: -1,
      reloading: false,
      silenced: false,
      burst: false,
    })
    const toggleMs = (weapon('usp').silencer?.toggleSeconds ?? 0) * 1000
    p.predict(0, false, false, usp(false), false) // register, deploy gate armed
    const t0 = deployMs('usp') + 10
    p.predict(t0, false, false, usp(true), false) // the toggle is seen: lock until t0 + toggleMs
    expect(p.predict(t0 + 200, true, true, usp(true), false), 'locked while held').toBe(false)
    p.predict(t0 + 300, false, false, knife(), false) // holster
    const back = t0 + 300 + deployMs('knife') + 10
    p.predict(back, false, false, usp(true), false) // redeploy the USP
    const pressAt = back + deployMs('usp') + 10 // past deploy, still inside the toggle lock
    expect(pressAt).toBeLessThan(t0 + toggleMs)
    expect(
      p.predict(pressAt, true, true, usp(true), false),
      'toggle lock survives the switch',
    ).toBe(false)
    expect(
      p.predict(t0 + toggleMs + 10, true, true, usp(true), false),
      'fires once the lock expires',
    ).toBe(true)
  })

  it('stream coverage beats the a-priori floors', () => {
    expect(cov.shots, 'shots').toBeGreaterThan(500)
    expect(cov.weaponChanges, 'weapon changes').toBeGreaterThan(100)
    expect(cov.silFlaps, 'silencer flaps').toBeGreaterThan(20)
    expect(cov.frozenTicks, 'frozen ticks').toBeGreaterThan(500)
    expect(cov.deadSpells, 'dead spells').toBeGreaterThan(10)
    expect(cov.reloadEpisodes, 'reload episodes').toBeGreaterThan(30)
    expect(cov.knifeTicks, 'knife ticks').toBeGreaterThan(1000)
  })
})

describe('client wedge fuzz: FireFeedback random streams', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const cov = { fireFx: 0, knifeSwings: 0, stabs: 0, ghostChecks: 0, burstFollowUps: 0 }

  function rig() {
    const calls: string[] = []
    const fx: FireFx = {
      viewFire: (weapon, silenced) => calls.push(`view:${weapon}:${silenced}`),
      eject: (weapon) => calls.push(`shell:${weapon}`),
      play: (id) => calls.push(`sfx:${id}`),
      swing: (stab, nowMs) => calls.push(`swing:${stab}:${nowMs}`),
    }
    return { calls, fx }
  }

  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: fx legality, knife cadence, no ghosts, and recovery`, () => {
      const rng = mulberry32(seed * 9001 + 3)
      const { calls, fx } = rig()
      const fb = new FireFeedback(fx)
      const me: StreamMe = {
        alive: true,
        weapon: 'm4a1',
        ammo: magOf('m4a1'),
        reloading: false,
        silenced: false,
        burst: false,
        frozen: false,
      }
      const snap = (): Me => ({ ...me, pos: [0, 0, -64] })
      let now = 0
      let firing = false
      let weaponChangeAt = -Infinity
      let reloadUntil = -1
      let frozenUntil = -1
      let deadUntil = -1
      const swings: { stab: boolean; at: number }[] = []
      const TICKS = 4000
      for (let i = 0; i < TICKS; i++) {
        const dt = 10 + rng() * 20
        now += dt
        const beforeAdvance = calls.length
        vi.advanceTimersByTime(Math.ceil(dt)) // burst follow-ups land between ticks
        cov.burstFollowUps += calls.slice(beforeAdvance).filter((c) => c.startsWith('view:')).length
        if (rng() < 0.08) firing = !firing
        const pressed = firing && rng() < 0.5
        let attack2Pressed = false
        if (me.alive) {
          if (rng() < 0.005) {
            const next = WEAPONS[Math.floor(rng() * WEAPONS.length)] ?? 'm4a1'
            if (next !== me.weapon) {
              me.weapon = next
              me.ammo = magOf(next) || -1
              me.burst = next === 'glock18' && rng() < 0.5
              me.silenced = false
              me.reloading = false
              reloadUntil = -1
              weaponChangeAt = now
              // ghost property: once the switch tick is heard, no leftover fx may still land
              fb.onTick(now, false, false, snap(), me.frozen)
              const before = calls.length
              vi.advanceTimersByTime(5000)
              now += 5000
              expect(calls.length, `t${i}: ghost fx after switching to ${next}`).toBe(before)
              cov.ghostChecks++
            }
          }
          if (weapon(me.weapon).silencer && rng() < 0.01) me.silenced = !me.silenced
          if (
            !me.reloading &&
            me.weapon !== 'knife' &&
            me.ammo < magOf(me.weapon) &&
            rng() < 0.004
          ) {
            me.reloading = true
            reloadUntil = now + (weapon(me.weapon).reload ?? 2) * 1000
          }
          if (me.reloading && now >= reloadUntil) {
            me.reloading = false
            me.ammo = magOf(me.weapon)
          }
          if (!me.frozen && rng() < 0.005) {
            me.frozen = true
            frozenUntil = now + 300 + rng() * 500
          }
          if (me.frozen && now >= frozenUntil) me.frozen = false
          if (me.weapon === 'knife' && rng() < 0.05) attack2Pressed = true
          if (rng() < 0.002) {
            me.alive = false
            deadUntil = now + 1500 + rng() * 1500
            fb.onTick(now, false, false, snap(), false)
            const before = calls.length
            vi.advanceTimersByTime(5000)
            now += 5000
            expect(calls.length, `t${i}: ghost fx after death`).toBe(before)
            cov.ghostChecks++
          }
        } else if (now >= deadUntil) {
          me.alive = true
          me.reloading = false
          me.ammo = magOf(me.weapon) || -1
          weaponChangeAt = now
        }
        const before = calls.length
        fb.onTick(
          now,
          firing,
          pressed,
          me.alive ? snap() : { ...snap(), alive: false },
          me.frozen,
          attack2Pressed,
        )
        const fresh = calls.slice(before)
        const fireFx = fresh.filter((c) => c.startsWith('view:') || c.startsWith('sfx:fire_'))
        if (fireFx.length > 0) {
          cov.fireFx += fireFx.length
          expect(me.alive, `t${i}: fx while dead`).toBe(true)
          expect(me.frozen, `t${i}: fx while frozen`).toBe(false)
          expect(me.reloading, `t${i}: fx mid-reload`).toBe(false)
          expect(me.weapon, `t${i}: gun fx on the knife`).not.toBe('knife')
          expect(now - weaponChangeAt, `t${i}: fx inside the deploy gate`).toBeGreaterThanOrEqual(
            deployMs(me.weapon),
          )
          me.ammo--
        }
        for (const c of fresh) {
          if (c.startsWith('swing:')) {
            const [, stab, at] = c.split(':')
            swings.push({ stab: stab === 'true', at: Number(at) })
            if (stab === 'true') cov.stabs++
            else cov.knifeSwings++
          }
        }
        // knife cadence [R]: swing re-arms pri +350 / sec +500; a stab re-arms both +1000
        const s = swings[swings.length - 1]
        const prev = swings.length > 1 ? swings[swings.length - 2] : undefined
        if (s && prev) {
          const need = prev.stab ? 1000 : s.stab ? 500 : 350
          expect(s.at - prev.at, `t${i}: knife cadence`).toBeGreaterThanOrEqual(need - 1)
        }
      }
      // must-recover tail: calm m4a1 fires, then the knife swings
      let t = now + 5000
      fb.onTick(
        t,
        false,
        false,
        { ...snap(), weapon: 'm4a1', ammo: 30, reloading: false, silenced: false },
        false,
      )
      t += deployMs('m4a1') + cycleMs('m4a1') + 20
      const before = calls.length
      fb.onTick(
        t,
        true,
        true,
        { ...snap(), weapon: 'm4a1', ammo: 30, reloading: false, silenced: false },
        false,
      )
      expect(
        calls.slice(before).some((c) => c.startsWith('view:m4a1')),
        'm4a1 fires after the stream',
      ).toBe(true)
      t += 2000
      fb.onTick(t, false, false, { ...snap(), weapon: 'knife', ammo: -1 }, false)
      t += deployMs('knife') + 20
      const beforeKnife = calls.length
      fb.onTick(t, true, true, { ...snap(), weapon: 'knife', ammo: -1 }, false)
      expect(
        calls.slice(beforeKnife).some((c) => c === `swing:false:${t}`),
        'knife swings after the stream',
      ).toBe(true)
    })
  }
  it('stream coverage beats the a-priori floors', () => {
    expect(cov.fireFx, 'fire fx').toBeGreaterThan(300)
    expect(cov.knifeSwings, 'knife swings').toBeGreaterThan(50)
    expect(cov.stabs, 'stabs').toBeGreaterThan(10)
    expect(cov.ghostChecks, 'ghost checks').toBeGreaterThan(10)
    expect(cov.burstFollowUps, 'burst follow-ups').toBeGreaterThan(20)
  })
})

describe('client wedge fuzz: ScopeTrack random streams', () => {
  const cov = { ownSounds: 0, forcedSilent: 0, resets: 0, levelChanges: 0 }
  for (let seed = 1; seed <= 4; seed++) {
    it(`seed ${seed}: sounds only on own toggles, forced changes silent`, () => {
      const rng = mulberry32(seed * 31337)
      const t = newScopeTrack()
      let now = 0
      let level = 0
      let pendingLevel: { level: number; at: number } | null = null
      for (let i = 0; i < 3000; i++) {
        now += 10 + rng() * 30
        if (rng() < 0.02) {
          scopeToggleInput(t, now)
          // the server answers a toggle with a level change 40-150 ms later
          pendingLevel = { level: level >= 2 ? 0 : level + 1, at: now + 40 + rng() * 110 }
        }
        if (pendingLevel && now >= pendingLevel.at) {
          level = pendingLevel.level
          pendingLevel = null
        }
        let forced = false
        if (rng() < 0.01 && level !== 0) {
          level = 0 // shot / reload / switch / death: no toggle behind it
          forced = true
        }
        if (rng() < 0.004) {
          scopeTrackReset(t)
          level = 0
          cov.resets++
        }
        if (level !== t.prev) cov.levelChanges++
        const sounds = scopeTrackUpdate(t, level, now)
        expect(t.prev, `t${i}: prev tracks the level`).toBe(level)
        if (sounds.length > 0) {
          cov.ownSounds++
          expect(now - t.lastToggleAt, `t${i}: sound without a recent toggle`).toBeLessThanOrEqual(
            SCOPE_TOGGLE_WINDOW_MS,
          )
        } else if (forced) cov.forcedSilent++
      }
    })
  }
  it('stream coverage beats the a-priori floors', () => {
    expect(cov.ownSounds, 'own-toggle sounds').toBeGreaterThan(20)
    expect(cov.forcedSilent, 'forced silent changes').toBeGreaterThan(20)
    expect(cov.resets, 'resets').toBeGreaterThan(5)
    expect(cov.levelChanges, 'level changes').toBeGreaterThan(100)
  })
})

describe('client wedge fuzz: Observer random streams', () => {
  const cov = { modeChanges: 0, followTicks: 0, acquisitions: 0, corpseDrops: 0, restarts: 0 }
  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: valid target, bounded finite roam, and mode-cycle recovery`, () => {
      const rng = mulberry32(seed * 5003)
      const ob = new Observer()
      const myId = 1 + Math.floor(rng() * 4)
      const players: ObsPlayer[] = []
      for (let id = 1; id <= 4; id++)
        players.push({ id, alive: true, team: id % 2 ? 'T' : 'CT', pos: [id * 100, 0, -64] })
      const deadAt = new Map<number, number>()
      let now = 0
      let jump = false
      let attack = false
      let attack2 = false
      let prevMode = ob.mode
      let prevTarget: number | null = null
      ob.start(0, [0, 0, 0])
      cov.restarts++
      const TICKS = 4000
      for (let i = 0; i < TICKS; i++) {
        const dt = 0.01 + rng() * 0.02
        now += dt
        if (rng() < 0.05) jump = !jump
        if (rng() < 0.05) attack = !attack
        if (rng() < 0.05) attack2 = !attack2
        for (const p of players) {
          if (p.id === myId) continue
          if (p.alive && rng() < 0.001) {
            p.alive = false
            deadAt.set(p.id, now)
          } else if (!p.alive && now - (deadAt.get(p.id) ?? 0) > DYING_TIME_S + 1 && rng() < 0.01) {
            p.alive = true // respawn
          }
          if (p.alive) {
            p.pos = [p.pos[0] + (rng() - 0.5) * 50, p.pos[1] + (rng() - 0.5) * 50, -64]
          }
        }
        if (rng() < 0.002) {
          ob.start(now, [rng() * 100, rng() * 100, -64], { jump, attack, attack2 })
          cov.restarts++
        }
        ob.think(
          now,
          dt,
          {
            jump,
            attack,
            attack2,
            forward: rng() < 0.3 ? (rng() < 0.5 ? 1 : -1) : 0,
            side: rng() < 0.3 ? (rng() < 0.5 ? 1 : -1) : 0,
            yaw: rng() * 360,
            pitch: rng() * 178 - 89,
          },
          players,
          myId,
        )
        // invariants
        expect(['roam', 'chase', 'ineye']).toContain(ob.mode)
        for (const v of [...ob.pos, ...ob.vel])
          expect(Number.isFinite(v), `t${i}: finite state`).toBe(true)
        if (ob.mode !== 'roam') {
          expect(ob.target, `t${i}: ${ob.mode} without a target`).not.toBeNull()
          const tp = players.find((p) => p.id === ob.target)
          expect(tp, `t${i}: target in the player list`).toBeDefined()
          expect(ob.target, `t${i}: never spectate self`).not.toBe(myId)
          if (tp && !tp.alive)
            // Bound, not exact: CheckTarget drops a corpse after DEAD_TARGET_DROP_S, but findNext
            // returns early inside FOLLOW_COOLDOWN_S and can re-acquire the still-valid corpse
            // (< DYING_TIME_S), so the carry lasts at most dying time + one follow cooldown.
            expect(
              now - (deadAt.get(tp.id) ?? 0),
              `t${i}: corpse target within dying time + follow cooldown`,
            ).toBeLessThan(DYING_TIME_S + FOLLOW_COOLDOWN_S + 0.05)
          cov.followTicks++
        }
        if (ob.mode === 'roam') {
          const speed = Math.hypot(ob.vel[0], ob.vel[1], ob.vel[2])
          expect(speed, `t${i}: roam speed bound`).toBeLessThanOrEqual(SPEC_MAX_SPEED + 1)
        }
        if (ob.mode !== prevMode) {
          cov.modeChanges++
          prevMode = ob.mode
        }
        if (ob.target !== null && ob.target !== prevTarget) cov.acquisitions++
        if (prevTarget !== null && ob.target === null) {
          const gone = players.find((p) => p.id === prevTarget)
          if (gone && !gone.alive) cov.corpseDrops++
        }
        prevTarget = ob.target
      }
      // must-recover tail: two stable alive targets; jump cycles all three modes, a target is held
      const stable = players.filter((p) => p.id !== myId).slice(0, 2)
      for (const p of players) p.alive = p.id !== myId && stable.includes(p)
      let t = now + 1
      const seen = new Set<string>()
      let heldTarget = false
      for (let k = 0; k < 12; k++) {
        ob.think(
          t,
          0.02,
          { jump: true, attack: false, attack2: false, forward: 0, side: 0, yaw: 0, pitch: 0 },
          players,
          myId,
        )
        ob.think(
          t + 0.01,
          0.01,
          { jump: false, attack: false, attack2: false, forward: 0, side: 0, yaw: 0, pitch: 0 },
          players,
          myId,
        )
        seen.add(ob.mode)
        if (ob.target !== null) heldTarget = true
        t += 0.3 // past INPUT_COOLDOWN_S
      }
      expect(
        seen.has('roam') && seen.has('chase') && seen.has('ineye'),
        'jump cycles all modes',
      ).toBe(true)
      expect(heldTarget, 'a follow target is acquired').toBe(true)
    })
  }
  it('directed: a dead chase target is held for the corpse window, then dropped', () => {
    // observer.cpp:298 HasTimePassedSinceDeath(2.0f): the follow target outlives its death by the
    // corpse window (2 s), pinned from below AND above - a 2 -> 0 mutation must go red here.
    const none: ObserverInput = {
      jump: false,
      attack: false,
      attack2: false,
      forward: 0,
      side: 0,
      yaw: 0,
      pitch: 0,
    }
    const ob = new Observer()
    const victim: ObsPlayer = { id: 2, alive: true, team: 'CT', pos: [100, 0, -64] }
    const players: ObsPlayer[] = [
      { id: 1, alive: false, team: 'T', pos: [0, 0, -64] },
      victim,
      { id: 3, alive: true, team: 'T', pos: [200, 0, -64] },
    ]
    let now = 0
    const step = (dt: number, inp: ObserverInput = none) => {
      now += dt
      ob.think(now, dt, inp, players, 1)
    }
    ob.start(now, [0, 0, -64])
    step(0.05, { ...none, attack: true })
    expect(ob.target, 'attack press acquires the next valid target').toBe(2)
    step(0.3, { ...none, jump: true })
    expect(ob.mode).toBe('chase')
    victim.alive = false
    step(0.05)
    const deathAt = now
    while (now < deathAt + 1.9) step(0.05)
    expect(ob.target, 'corpse still followed at death + 1.9 s').toBe(2)
    while (now < deathAt + 2.3) step(0.05)
    expect(ob.target, 'off the corpse by death + 2 s + follow cooldown + slack').toBe(3)
  })

  it('stream coverage beats the a-priori floors', () => {
    expect(cov.modeChanges, 'mode changes').toBeGreaterThan(30)
    expect(cov.followTicks, 'chase/ineye ticks').toBeGreaterThan(500)
    expect(cov.acquisitions, 'target acquisitions').toBeGreaterThan(50)
    expect(cov.corpseDrops, 'corpse drops').toBeGreaterThan(0)
    expect(cov.restarts, 'restarts').toBeGreaterThan(10)
  })
})
