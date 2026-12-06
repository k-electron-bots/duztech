import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FireFeedback, type FireFx, type Me } from '../src/fire-feedback'
import { deployMs } from '../src/shot-fx'
import { SOUND_SPECS } from '../src/sfx'

// #58 follow-up: the main.ts own-shot wiring (predict -> view/kick/brass/sound, burst follow-ups, gun-state
// sounds, timer cleanup) lives in a tested module, so wiring mutants die here instead of surviving in main.ts.

const me = (o: Partial<Me> = {}): Me => ({
  alive: true,
  weapon: 'm4a1',
  ammo: 30,
  reloading: false,
  silenced: false,
  burst: false,
  pos: [1, 2, -64],
  ...o,
})

function rig() {
  const calls: string[] = []
  const fx: FireFx = {
    viewFire: (weapon, silenced, nowMs) => calls.push(`view:${weapon}:${silenced}`),
    eject: (weapon, feetZ) => calls.push(`shell:${weapon}:${feetZ}`),
    play: (id, vol) => calls.push(`sfx:${id}:${vol}`),
    swing: (stab, nowMs) => calls.push(`swing:${stab}:${nowMs}`),
  }
  return { calls, fx }
}

describe('own-shot feedback wiring', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('a predicted shot plays view kick, brass from the sim feet z, and the fire sound at once', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me(), false) // register weapon, start the deploy gate
    fb.onTick(deployMs('m4a1') + 1, true, true, me(), false)
    expect(calls).toEqual(['view:m4a1:false', 'shell:m4a1:-64', 'sfx:fire_m4a1:1'])
  })

  it('a predicted Glock burst replays the full feedback at +10/+20 ms from the press-time state', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const g = me({ weapon: 'glock18', burst: true })
    fb.onTick(0, false, false, g, false)
    fb.onTick(deployMs('glock18') + 1, true, true, g, false)
    expect(calls).toEqual(['view:glock18:false', 'shell:glock18:-64', 'sfx:fire_glock18:1'])
    vi.advanceTimersByTime(10)
    expect(calls.length).toBe(6)
    vi.advanceTimersByTime(10)
    expect(calls.length).toBe(9)
    expect(calls[8]).toBe('sfx:fire_glock18:1')
  })

  it('a weapon switch cancels pending burst follow-ups (no ghost brass on the new gun)', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 1, true, true, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 2, false, false, me({ weapon: 'usp' }), false) // switch before follow-ups
    vi.advanceTimersByTime(50)
    expect(calls.length).toBe(3) // only the press tick played
  })

  it('death cancels pending burst follow-ups', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 1, true, true, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 2, false, false, me({ alive: false, weapon: 'glock18' }), false)
    vi.advanceTimersByTime(50)
    expect(calls.length).toBe(3)
  })

  it('a confirmed server shot event plays nothing; an unpredicted one plays the full feedback', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me(), false)
    const t = deployMs('m4a1') + 1
    fb.onTick(t, true, true, me(), false)
    calls.length = 0
    fb.onShotEvent(me(), t + 50) // the predicted shot's event: silent
    expect(calls).toEqual([])
    fb.onShotEvent(me(), t + 100) // a shot the predictor missed: plays now
    expect(calls).toEqual(['view:m4a1:false', 'shell:m4a1:-64', 'sfx:fire_m4a1:1'])
  })

  it('gun-state sounds: deploy on the first snapshot, reload edges, and prevGun resets on death', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onGunState(me({ ammo: 12 })) // first snapshot: deploy
    expect(calls).toEqual(['sfx:deploy:1'])
    fb.onGunState(me({ ammo: 12 })) // unchanged: nothing
    expect(calls.length).toBe(1)
    fb.onGunState(me({ ammo: 12, reloading: true }))
    expect(calls[1]).toBe('sfx:reload_start:1')
    fb.onGunState(me({ ammo: 12, reloading: true }))
    expect(calls.length).toBe(2) // rising edge only
    fb.onGunState(me({ ammo: 30 })) // reload finished with fresh ammo
    expect(calls[2]).toBe('sfx:reload_clip:1')
    fb.onGunState(undefined) // died: reset
    fb.onGunState(me({ ammo: 30 })) // respawned with the same gun in the same state: fresh deploy
    expect(calls[3]).toBe('sfx:deploy:1') // treated as a fresh state, not a reload finish
  })

  it('gun-state sounds: a silencer toggle plays once; a steady silenced state stays silent', () => {
    // Guards the prevGun carry of `silenced`: without it the attach edge replays on every snapshot.
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onGunState(me({ weapon: 'usp' })) // first snapshot: deploy only
    expect(calls).toEqual(['sfx:deploy:1'])
    fb.onGunState(me({ weapon: 'usp', silenced: true })) // attach edge
    expect(calls).toEqual(['sfx:deploy:1', 'sfx:silencer_on:1'])
    fb.onGunState(me({ weapon: 'usp', silenced: true })) // steady silenced: silent
    fb.onGunState(me({ weapon: 'usp', silenced: true }))
    expect(calls.length).toBe(2)
    fb.onGunState(me({ weapon: 'usp' })) // detach edge
    expect(calls[2]).toBe('sfx:silencer_off:1')
    fb.onGunState(me({ weapon: 'usp' })) // steady unsilenced: silent
    expect(calls.length).toBe(3)
  })
})

describe('burst cut short (predictor pending cleanup)', () => {
  it('a reload clears leftover burst predictions so they cannot swallow a real shot', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 1, true, true, me({ weapon: 'glock18', burst: true }), false) // 3 predicted
    fb.onTick(
      deployMs('glock18') + 2,
      false,
      false,
      me({ weapon: 'glock18', burst: true, reloading: true }),
      false,
    )
    calls.length = 0
    fb.onShotEvent(me({ weapon: 'glock18', burst: true }), deployMs('glock18') + 60)
    expect(calls).toEqual(['view:glock18:false', 'shell:glock18:-64', 'sfx:fire_glock18:1']) // not swallowed
  })
  it('death and a same-gun respawn clears leftover burst predictions', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me({ weapon: 'glock18', burst: true }), false)
    fb.onTick(deployMs('glock18') + 1, true, true, me({ weapon: 'glock18', burst: true }), false) // 3 predicted
    fb.onTick(deployMs('glock18') + 2, false, false, me({ alive: false, weapon: 'glock18' }), false) // died
    fb.onTick(
      deployMs('glock18') + 102,
      false,
      false,
      me({ weapon: 'glock18', burst: true }),
      false,
    ) // respawned, same gun
    calls.length = 0
    fb.onShotEvent(me({ weapon: 'glock18' }), deployMs('glock18') + 110)
    expect(calls).toEqual(['view:glock18:false', 'shell:glock18:-64', 'sfx:fire_glock18:1']) // not swallowed
  })
  it('an empty magazine does not replay in-flight burst predictions', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, me({ weapon: 'glock18', burst: true, ammo: 3 }), false)
    fb.onTick(
      deployMs('glock18') + 1,
      true,
      true,
      me({ weapon: 'glock18', burst: true, ammo: 3 }),
      false,
    )
    // Production order (review #519 r1): the events and the ammo count ride the same snap, so the
    // events confirm BEFORE the count drops. The server fired only 2 of the 3 predicted rounds
    // (the mag ran dry); both were predicted, so both confirm silently.
    fb.onShotEvent(me({ weapon: 'glock18' }), deployMs('glock18') + 60)
    fb.onShotEvent(me({ weapon: 'glock18' }), deployMs('glock18') + 70)
    fb.onTick(
      deployMs('glock18') + 72,
      false,
      false,
      me({ weapon: 'glock18', burst: true, ammo: 1 }),
      false,
    )
    let plays = calls.filter((c) => c.startsWith('view:')).length
    expect(plays, 'press only: no replays of predicted rounds').toBe(1)
    // Tooling order (the DUZ_LOSS_RATE / DUZ_JITTER_MS path, no client tick dedupe): the count
    // lands while events are still in flight. The pre-fix clamp truncated the queue and replayed
    // the late events; both must still confirm silently.
    const t1 = deployMs('glock18') + 2500
    fb.onTick(t1, true, true, me({ weapon: 'glock18', burst: true, ammo: 3 }), false)
    fb.onTick(t1 + 2, false, false, me({ weapon: 'glock18', burst: true, ammo: 1 }), false)
    fb.onShotEvent(me({ weapon: 'glock18' }), t1 + 60)
    fb.onShotEvent(me({ weapon: 'glock18' }), t1 + 70)
    plays = calls.filter((c) => c.startsWith('view:')).length
    expect(plays, 'jittered count + late events: still no replays').toBe(2)
    // the orphaned third-round prediction expires instead of swallowing a later shot's event
    const t2 = deployMs('glock18') + 4200
    fb.onTick(t2, true, true, me({ weapon: 'glock18', burst: true, ammo: 30 }), false)
    fb.onShotEvent(me({ weapon: 'glock18' }), t2 + 60)
    plays = calls.filter((c) => c.startsWith('view:')).length
    expect(plays, 'post-expiry press plays once; its event confirms silently').toBe(3)
  })
})

describe('knife attack presentation (row 1.166)', () => {
  const knife = () => me({ weapon: 'knife', ammo: -1 })

  it('a press presents the whoosh and the swing motion at once, after the deploy lock', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    fb.onTick(0, false, false, knife(), false) // register the knife, start the deploy gate
    fb.onTick(100, true, true, knife(), false) // inside the deploy lock: nothing
    expect(calls).toEqual([])
    fb.onTick(deployMs('knife') + 1, true, true, knife(), false)
    expect(calls).toEqual([`sfx:knife_swing:1`, `swing:false:${deployMs('knife') + 1}`])
  })

  it('held attack1 re-presents on the 350 ms miss cadence', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, true, true, knife(), false)
    fb.onTick(t0 + 100, true, false, knife(), false) // held, inside the cadence: nothing
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 350, true, false, knife(), false)
    expect(calls).toEqual([
      'sfx:knife_swing:1',
      `swing:false:${t0}`,
      'sfx:knife_swing:1',
      `swing:false:${t0 + 350}`,
    ])
  })

  it('the stab edge presents the stab motion on the 1000 ms cadence, ahead of a held swing', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, false, false, knife(), false, true) // attack2 edge
    expect(calls).toEqual(['sfx:knife_swing:1', `swing:true:${t0}`])
    fb.onTick(t0 + 500, false, false, knife(), false, true) // another edge inside the cadence
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 1000, false, false, knife(), false, true)
    expect(calls.length).toBe(4)
    expect(calls[3]).toBe(`swing:true:${t0 + 1000}`)
  })

  it('a stab locks the swing for the full 1000 ms: held fire presents nothing until it lapses', () => {
    // Judge 12-06 (#510): pin the stab lock on the swing path. Held attack1 at +500..+1000 ms
    // after a stab presents no second swing; +1100 and later does. Mutation-checked: halving the
    // stab lock (1000 -> 500 in fire-feedback.ts) turns this red at the +500 check.
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, false, false, knife(), false, true) // stab: both gates +1000
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 500, true, true, knife(), false) // held fire inside the lock: nothing
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 999, true, false, knife(), false) // still inside: nothing
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 1100, true, false, knife(), false) // lock lapsed: the swing presents
    expect(calls.length).toBe(4)
    expect(calls[3]).toBe(`swing:false:${t0 + 1100}`)
  })

  it('a swing re-arms attack1 at +350 but attack2 only at +500, matching the sim gates', () => {
    // Judge review of #510: a single 350 ms gate let a stab press at 350-500 ms predict a whoosh
    // and motion the sim (secondary gate +0.5 s) rejects. Primary and secondary are gated apart.
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, true, true, knife(), false) // swing: primary +350, secondary +500
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 350, false, false, knife(), false, true) // stab edge: secondary not ready
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 400, true, false, knife(), false) // a held swing at +400: primary ready, presents
    expect(calls.length).toBe(4)
    expect(calls[3]).toBe(`swing:false:${t0 + 400}`)
    fb.onTick(t0 + 500, false, false, knife(), false, true) // the stab presents once +500 lands
    expect(calls.length).toBe(4) // the +400 swing re-armed the secondary gate to +900
    fb.onTick(t0 + 900, false, false, knife(), false, true)
    expect(calls.length).toBe(6)
    expect(calls[5]).toBe(`swing:true:${t0 + 900}`)
  })

  it('freeze blocks the presentation; death clears the cadence so respawn re-deploys', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, true, true, knife(), true) // frozen
    expect(calls).toEqual([])
    fb.onTick(t0, true, true, knife(), false)
    expect(calls.length).toBe(2)
    fb.onTick(t0 + 350, false, false, me({ alive: false, weapon: 'knife' }), false) // died
    fb.onTick(t0 + 400, true, true, knife(), false) // respawned with the knife: deploy gate again
    expect(calls.length).toBe(2)
  })

  it('switching to a gun stops knife presentation (and the gun predicts normally)', () => {
    const { calls, fx } = rig()
    const fb = new FireFeedback(fx)
    const t0 = deployMs('knife') + 1
    fb.onTick(0, false, false, knife(), false)
    fb.onTick(t0, true, true, knife(), false)
    expect(calls.length).toBe(2)
    const t1 = t0 + 400
    fb.onTick(t1, true, true, me(), false) // switched to m4a1 mid-hold: no knife swing
    expect(calls.length).toBe(2)
  })
})
