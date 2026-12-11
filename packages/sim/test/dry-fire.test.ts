import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import {
  type FireInput,
  autoReload,
  deployGun,
  newGun,
  shotgunIdle,
  startReload,
  tickGun,
  tryBurstFollowUp,
  tryFire,
} from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// Issue #42, row 1.27. Empty trigger pull: click, no shot, no reload, next-attack lock (source-read [R]).
// Auto-reload starts only on a tick with no trigger held and the lock expired (rig: ~11 ticks after release).
// Row 1.357 (judge 12-10, bit-exact): the lock is the source's relative float32 countdown (plain delay
// constant written at the click, one f32 frametime decrement per frame, fire gate reads it <= 0), not an
// integer tick count. 0.2f crosses at 20 decrements; 1.0f (shell guns) stays positive after 100 and crosses
// at 101 - the clean delay / 0.01 model was one row early there.
const fi = (tick: number, o: Partial<FireInput> = {}): FireInput => ({
  tick,
  seed: 0,
  speed2d: 0,
  onGround: true,
  ducked: false,
  yaw: 0,
  pitch: 0,
  trigger: true,
  triggerEdge: true,
  rng: new Rng(1),
  ...o,
})

describe('dry fire (#42)', () => {
  it('an empty pull clicks, fires nothing, does not reload, and arms the 0.2f countdown', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    expect(tryFire(g, fi(100))).toBeNull()
    expect(g.reloadDoneTick).toBe(0)
    expect(g.dryClickTick).toBe(100)
    // The write is the plain delay constant (weapons.cpp:1755-1790), not yet decremented on its own tick
    // (the decrement runs at PostThink end, player.cpp:5496-5497; tickGun runs before the fire checks).
    expect(g.primaryCd).toBe(Math.fround(0.2))
    expect(g.nextFireTick).toBe(0) // no integer lock is armed (1.357)
  })

  it('held auto trigger on empty: a click every 20 ticks, never a reload, over 300 ticks', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    const clicks: number[] = []
    for (let t = 100; t < 400; t++) {
      tickGun(g, t)
      tryFire(g, fi(t, { triggerEdge: t === 100 }))
      if (g.dryClickTick === t) clicks.push(t)
      autoReload(g, t, true)
    }
    expect(g.reloadDoneTick).toBe(0)
    expect(clicks[0]).toBe(100)
    expect(clicks[1]).toBe(120)
    expect(clicks).toHaveLength(15)
  })

  it('no click inside the lock', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100))
    g.dryClickTick = -1
    tryFire(g, fi(119))
    expect(g.dryClickTick).toBe(-1)
  })

  it('semi guns click once per press, not while held', () => {
    const g = newGun('usp')
    g.ammo = 0
    tryFire(g, fi(100, { triggerEdge: true }))
    expect(g.dryClickTick).toBe(100)
    g.dryClickTick = -1
    for (let t = 101; t <= 130; t++) tickGun(g, t)
    tryFire(g, fi(130, { triggerEdge: false })) // held, no new press
    expect(g.dryClickTick).toBe(-1)
    tickGun(g, 131)
    tryFire(g, fi(131, { triggerEdge: true })) // new press
    expect(g.dryClickTick).toBe(131)
  })

  it('semi dry re-click waits for the float32 countdown: rejected at +19, accepted at +20 (1.357)', () => {
    const g = newGun('usp')
    g.ammo = 0
    tryFire(g, fi(100, { triggerEdge: true }))
    expect(g.dryClickTick).toBe(100)
    g.dryClickTick = -1
    for (let t = 101; t <= 119; t++) tickGun(g, t)
    tryFire(g, fi(119, { triggerEdge: true })) // chain(19) = +0.009999984875 > 0
    expect(g.dryClickTick).toBe(-1)
    tickGun(g, 120)
    tryFire(g, fi(120, { triggerEdge: true })) // chain(20) = -1.49e-8 <= 0
    expect(g.dryClickTick).toBe(120)
  })

  it('auto dry re-click rides the countdown: no click at +19, click at +20 (1.357)', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100))
    g.dryClickTick = -1
    for (let t = 101; t <= 119; t++) tickGun(g, t)
    tryFire(g, fi(119, { triggerEdge: false }))
    expect(g.dryClickTick).toBe(-1)
    tickGun(g, 120)
    tryFire(g, fi(120, { triggerEdge: false }))
    expect(g.dryClickTick).toBe(120)
  })

  it('shell dry pull: Reload() starts, then the 1.0f countdown holds shell 1 and the re-click to +101 (1.357)', () => {
    // wpn_m3.cpp:96-104 (stock branch): empty pull calls Reload() FIRST, then np = GetNextAttackDelay(1).
    // 1.0f stays positive after 100 decrements and crosses <= 0 at 101; DefaultShotgunReload returns while
    // np > timebase (weapons.cpp:1583), so shell 1 waits out the countdown, one row past the clean 100.
    const g = newGun('m3')
    g.ammo = 0
    expect(tryFire(g, fi(100))).toBeNull()
    expect(g.dryClickTick).toBe(100)
    expect(g.shellState).toBe(1) // the shell reload started on the pull
    expect(g.primaryCd).toBe(Math.fround(1))
    g.dryClickTick = -1
    let shell1 = 0
    for (let t = 101; t <= 220; t++) {
      tickGun(g, t)
      const before = g.shellsLoaded
      shotgunIdle(g, t)
      if (!shell1 && g.shellsLoaded > before) shell1 = t
    }
    expect(shell1).toBe(201) // set + 101, not set + 100
    expect(g.dryClickTick).toBe(-1) // no trigger held the whole time
  })

  it('shell dry re-click under a held trigger: rejected at +100, accepted at +101 (1.357)', () => {
    const g = newGun('m3')
    g.ammo = 0
    tryFire(g, fi(100))
    g.dryClickTick = -1
    for (let t = 101; t <= 200; t++) tickGun(g, t)
    tryFire(g, fi(200, { triggerEdge: true })) // chain(100) still > 0
    expect(g.dryClickTick).toBe(-1)
    tickGun(g, 201)
    tryFire(g, fi(201, { triggerEdge: true })) // chain(101) <= 0
    expect(g.dryClickTick).toBe(201)
  })

  it('auto-reload starts after release once the lock has expired, not before', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100)) // dry click: primaryCd = 0.2f, the gate opens again at 120
    for (let t = 101; t <= 105; t++) tickGun(g, t)
    autoReload(g, 105, false) // released but still locked
    expect(g.reloadDoneTick).toBe(0)
    for (let t = 106; t <= 110; t++) tickGun(g, t)
    autoReload(g, 110, true) // lock over? no, and held
    expect(g.reloadDoneTick).toBe(0)
    for (let t = 111; t <= 120; t++) tickGun(g, t)
    autoReload(g, 120, true) // lock over but trigger held
    expect(g.reloadDoneTick).toBe(0)
    autoReload(g, 120, false)
    expect(g.reloadDoneTick).toBe(120 + 306) // float32 countdown: 3.05 s is 306 frames, not 305
  })

  it('auto-reload does nothing with a non-empty magazine or no reserve', () => {
    const g = newGun('m4a1')
    autoReload(g, 500, false)
    expect(g.reloadDoneTick).toBe(0)
    const h = newGun('m4a1')
    h.ammo = 0
    h.reserve = 0
    autoReload(h, 500, false)
    expect(h.reloadDoneTick).toBe(0)
  })

  it('in a game: last round then held trigger never reloads; release starts it; click event is emitted', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const p = g.addPlayer(1, 'a', 'T')
    for (let i = 0; i < 80; i++) g.step()
    const gun = p.guns[p.slot]
    if (!gun) throw new Error('no gun')
    gun.ammo = 0
    let clicks = 0
    p.input = { ...p.input, fire: true, firePresses: 1 }
    for (let i = 0; i < 100; i++) {
      for (const e of g.step()) if (e.t === 'dry') clicks++
      p.input = { ...p.input, fire: true, firePresses: 0 }
    }
    expect(gun.reloadDoneTick).toBe(0)
    expect(clicks).toBeGreaterThan(0)
    p.input = { ...p.input, fire: false }
    for (let i = 0; i < 30; i++) g.step()
    expect(gun.reloadDoneTick).toBeGreaterThan(0)
  })

  it('reserve 0: the empty pull still clicks and locks (source clicks on empty regardless of reserve), no reload ever starts', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    g.reserve = 0
    expect(tryFire(g, fi(100))).toBeNull()
    expect(g.dryClickTick).toBe(100)
    expect(g.primaryCd).toBe(Math.fround(0.2))
    expect(autoReload(g, 200, false)).toBe(false)
    expect(g.reloadDoneTick).toBe(0)
  })

  it('Glock burst that runs dry mid-burst: remaining rounds stop, no click, no reload until the trigger is released', () => {
    const g = newGun('glock18')
    g.burstMode = true
    g.ammo = 2
    tickGun(g, 100)
    expect(tryFire(g, fi(100))).not.toBeNull() // round 1, burstLeft 2
    expect(g.ammo).toBe(1)
    const r2 = tryBurstFollowUp(g, fi(101))
    expect(r2).not.toBeNull()
    expect(g.ammo).toBe(0)
    expect(tryBurstFollowUp(g, fi(102))).toBeNull() // round 3: empty, burst ends
    expect(g.burstLeft).toBe(0)
    expect(g.dryClickTick).toBe(-1) // the follow-up never clicks
    expect(g.reloadDoneTick).toBe(0)
    // The 0.5f burst countdown from the press: chain(50) is still +1.937e-7 > 0 at 150, chain(51) <= 0 at 151.
    for (let t = 101; t <= 103; t++) tickGun(g, t)
    expect(autoReload(g, 103, true)).toBe(false) // trigger still held
    for (let t = 104; t <= 120; t++) tickGun(g, t)
    expect(autoReload(g, 120, true)).toBe(false)
    expect(autoReload(g, 120, false)).toBe(false) // burst gate (51 ticks) still running
    for (let t = 121; t <= 150; t++) tickGun(g, t)
    expect(autoReload(g, 150, false)).toBe(false) // gate opens at press + 51
    tickGun(g, 151)
    expect(autoReload(g, 151, false)).toBe(true)
  })

  it('deploy lock and dry lock: auto-reload waits for the later of the two; the deploy gate also blocks a manual reload', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    deployGun(g, 100) // deploy gate until 100 + deployTicks
    const until = g.deployUntilTick
    expect(startReload(g, 100)).toBe(false) // manual reload blocked by the deploy gate
    expect(autoReload(g, until - 1, false)).toBe(false)
    expect(autoReload(g, until, false)).toBe(true)
    const h = newGun('m4a1')
    h.ammo = 0
    tryFire(h, fi(500)) // dry click: primaryCd = 0.2f, the gate opens again at 520
    for (let t = 501; t <= 519; t++) tickGun(h, t)
    expect(autoReload(h, 519, false)).toBe(false)
    tickGun(h, 520)
    expect(autoReload(h, 520, false)).toBe(true)
  })

  it('manual reload during the dry-fire lock is refused: the reload branch sits behind the attack cycle (#90 r3, source-read; supersedes the earlier interpretation)', () => {
    const g = newGun('m4a1')
    g.ammo = 0
    tryFire(g, fi(100)) // dry click: primaryCd = 0.2f
    for (let t = 101; t <= 105; t++) tickGun(g, t)
    expect(startReload(g, 105)).toBe(false)
    for (let t = 106; t <= 120; t++) tickGun(g, t)
    expect(startReload(g, 120)).toBe(true) // the countdown crossed <= 0 at 120
  })

  it('held semi trigger after the last round: no auto-reload while held, reload once released [interpretation, unverified]', () => {
    const g = newGun('usp')
    g.ammo = 1
    expect(tryFire(g, fi(100))).not.toBeNull()
    expect(g.ammo).toBe(0)
    for (let t = 101; t <= 401; t++) tickGun(g, t) // drain the 0.15f fire-cycle countdown like the game loop
    expect(autoReload(g, 400, true)).toBe(false)
    expect(autoReload(g, 401, false)).toBe(true)
  })
})
