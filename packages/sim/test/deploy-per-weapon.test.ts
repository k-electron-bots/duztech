import { describe, expect, it } from 'vitest'
import { Game, type Player, type PlayerInput } from '../src/game'
import { DEFAULT_DEPLOY_TICKS, deployGun, newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { WEAPONS, weapon } from '../src/weapons'

// Row 1.25, per weapon. SOURCE-DERIVED ([R], not rig-measured: rig-blocked, see the ledger row).
// Every in-game weapon's Deploy() in the reference source tree (dlls/wpn_shared/wpn_<id>.cpp), read 12-04:
//   knife   Deploy: m_iSwing = 0, max speed, DefaultDeploy. Holster (not Deploy) writes m_flNextAttack = 0.5 s,
//           and the NEXT weapon's DefaultDeploy overwrites it with 0.75, so the knife's own deploy gate is 0.75.
//   usp     Deploy: m_flAccuracy = 0.92, DefaultDeploy.
//   glock18 Deploy: burst off, shots fired and shoot timer 0, m_flAccuracy = 0.9, DefaultDeploy.
//   m4a1    Deploy: m_bDelayFire, m_flAccuracy = 0.2, m_iShotsFired = 0, DefaultDeploy.
//   awp     Deploy: DefaultDeploy, then m_flNextAttack = GetNextAttackDelay(1.45), primary = that, secondary +1.0.
//   DefaultDeploy (weapons.cpp:1492-1523): m_flNextAttack = 0.75, idle 1.5, FOV reset to 90.
// The armoury M4A1 is the same CM4A1::Deploy (GiveNamedItem), so it shares the m4a1 row.
const NO_BUY = ['knife', 'usp', 'glock18', 'm4a1', 'awp'] as const
const DEPLOY_TICKS: Record<(typeof NO_BUY)[number], number> = {
  knife: 75,
  usp: 75,
  glock18: 75,
  m4a1: 75,
  awp: 145,
}

describe('per-weapon deploy table (row 1.25, source-derived)', () => {
  it('every in-game weapon is covered by the table', () => {
    for (const id of NO_BUY) expect(WEAPONS.some((w) => w.id === id)).toBe(true)
  })

  it.each(NO_BUY)('%s: deployGun sets the no-act gate to the source Deploy() time', (id) => {
    const g = newGun(id)
    deployGun(g, 1000)
    expect(g.deployUntilTick).toBe(1000 + DEPLOY_TICKS[id])
    expect(weapon(id).deployTicks ?? DEFAULT_DEPLOY_TICKS).toBe(DEPLOY_TICKS[id])
  })

  it('stored accuracy written by Deploy(): usp 0.92, glock 0.9, m4a1 0.2', () => {
    const usp = newGun('usp')
    usp.acc = 0.5
    deployGun(usp, 0)
    expect(usp.acc).toBe(0.92)
    const glock = newGun('glock18')
    glock.acc = 0.5
    deployGun(glock, 0)
    expect(glock.acc).toBe(0.9) // literal on purpose: source m_flAccuracy = 0.9f, not the exported constant
    const m4 = newGun('m4a1')
    m4.acc = 1.2
    m4.shots = 9
    deployGun(m4, 0)
    expect([m4.acc, m4.shots]).toEqual([0.2, 0])
  })

  it('AWP: scope lock 1.0 s (secondary +1.0) sits under the 1.45 s player gate; no other weapon has a scope lock', () => {
    const awp = newGun('awp')
    deployGun(awp, 0)
    expect(awp.nextSecondaryTick).toBe(100)
    for (const id of ['knife', 'usp', 'glock18', 'm4a1'] as const) {
      const g = newGun(id)
      deployGun(g, 0)
      expect(g.nextSecondaryTick).toBe(0)
    }
  })
})

describe('per-weapon deploy through Game.step: first action after a switch (replay)', () => {
  const setup = () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 't1', 'T')
    const b = g.addPlayer(2, 'c1', 'CT')
    g.startRound()
    while (g.phase === 'freeze') g.step()
    for (let i = 0; i < 300; i++) g.step() // let every spawn gate expire
    return { g, a, b }
  }
  const press = (a: Player, over: Partial<PlayerInput>) => {
    a.input = { ...a.input, ...over }
  }
  const switchTo = (g: Game, a: Player, slot: 1 | 2 | 3) => {
    press(a, { slot })
    g.step()
    press(a, { slot: 0 })
  }
  /** Ticks from the switch to the first shot event (guns) or damage to a victim 40u ahead (knife). */
  const firstAction = (id: (typeof NO_BUY)[number]): number => {
    const { g, a, b } = setup()
    if (id === 'awp') a.guns[1] = newGun('awp')
    if (id === 'm4a1') a.guns[1] = newGun('m4a1')
    // Hold the holstered pistol's gate open, then switch away to the knife so every target is a real switch-in.
    const slot = id === 'knife' ? 3 : id === 'usp' || id === 'glock18' ? 2 : 1
    if (id === 'usp') a.guns[2] = newGun('usp')
    if (id === 'glock18') a.guns[2] = newGun('glock18')
    const other = slot === 3 ? 2 : 3
    switchTo(g, a, other)
    for (let i = 0; i < 200; i++) g.step()
    a.move.pos = [-2350, -416, -64]
    a.move.vel = [0, 0, 0]
    b.move.pos = [-2310, -416, -64]
    b.move.vel = [0, 0, 0]
    b.health = 100000
    press(a, { fire: false })
    // face the victim
    a.input = { ...a.input, cmd: { ...a.input.cmd, yaw: 0, pitch: 0 } }
    switchTo(g, a, slot)
    const t0 = g.tick
    const hp = b.health
    for (let i = 0; i < 300; i++) {
      press(a, { fire: i % 2 === 0, firePresses: i % 2 === 0 ? 1 : 0 })
      const ev = g.step()
      const acted = id === 'knife' ? b.health < hp : ev.some((e) => e.t === 'shot' && e.id === a.id)
      if (acted) return g.tick - t0
    }
    return -1
  }

  it.each(NO_BUY)(
    '%s: first action is no earlier than the source deploy time, and within 2 ticks of it',
    (id) => {
      const t = firstAction(id)
      const want = DEPLOY_TICKS[id]
      expect(t).toBeGreaterThanOrEqual(want)
      expect(t).toBeLessThanOrEqual(want + 2)
    },
  )

  it('armoury M4A1 pickup deploys the picked-up gun with the same 75 tick gate', () => {
    const { g, a } = setup()
    const pk = g.map.pickups.find((p) => p.weapon === 'm4a1')
    if (!pk) throw new Error('no m4a1 pickup in the arena')
    a.guns[1] = undefined
    a.move.pos = [pk.pos[0], pk.pos[1], pk.pos[2]]
    g.step()
    const slotIx = 1 as 1 | 2 | 3 // widened: the undefined write above would otherwise narrow this read
    const picked = a.guns[slotIx]
    expect(picked?.weaponId).toBe('m4a1')
    expect(picked?.nextFireTick).toBe(g.tick + 75)
  })

  it('Glock deployGun clears burstMode, burstLeft and burstNextTick (Deploy: m_bBurstFire = false, shots fired 0, shoot timer 0)', () => {
    const g = newGun('glock18')
    g.burstMode = true
    g.burstLeft = 2
    g.burstNextTick = 500
    deployGun(g, 1000)
    expect([g.burstMode, g.burstLeft, g.burstNextTick]).toEqual([false, 0, 0])
  })

  it.each([
    ['usp', 75],
    ['m4a1', 75],
    ['awp', 145],
  ] as const)(
    'a dropped %s picked up from a weapon box is deployed: gate = pickup tick + %i',
    (id, ticks) => {
      const { g, a, b } = setup()
      const w = weapon(id)
      const gun = newGun(id)
      a.guns[w.slot] = gun
      a.slot = w.slot
      a.move.pos = [-1500, -500, -64]
      b.move.pos = [-1000, 300, -64]
      ;(g as unknown as { damage: (...x: unknown[]) => void }).damage(
        b,
        a,
        1000,
        0,
        'chest',
        'usp',
        [],
      )
      const box = g.boxes.find((x) => x.weapon === id)
      if (!box) throw new Error('no box dropped')
      b.guns[w.slot] = undefined
      b.move.pos = [box.pos[0], box.pos[1], box.pos[2]]
      for (let i = 0; i < 300 && !b.guns[w.slot]; i++) g.step()
      const got = b.guns[w.slot]
      expect(got?.weaponId).toBe(id)
      // deployGun ran at the pickup tick (the tick just stepped): the gate is that tick + the source time
      expect(got?.deployUntilTick).toBe(g.tick + ticks)
    },
  )
})
