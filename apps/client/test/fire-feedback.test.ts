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
  it('an empty magazine trims leftover burst predictions', () => {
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
    // server fired only 2 rounds (mag had 3, one was spent before the burst): snapshot now says 1
    fb.onTick(
      deployMs('glock18') + 2,
      false,
      false,
      me({ weapon: 'glock18', burst: true, ammo: 1 }),
      false,
    )
    fb.onShotEvent(me({ weapon: 'glock18' }), deployMs('glock18') + 60)
    fb.onShotEvent(me({ weapon: 'glock18' }), deployMs('glock18') + 70)
    const plays = calls.filter((c) => c.startsWith('view:')).length
    // press tick + the third event (the first event confirms silently; the leftover prediction was trimmed)
    expect(plays).toBe(2)
  })
})
