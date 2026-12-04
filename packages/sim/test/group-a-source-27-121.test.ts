import { describe, expect, it } from 'vitest'
import { Game } from '../src/game'
import { type FireInput, newGun, tickGun, tryFire } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import entities from '../src/maps/arena-entities-full.json'
import { Rng } from '../src/rng'
import { armouryReserve } from '../src/weapons'

/**
 * Group A verification, batch 2: rows 1.27, 1.121.
 * Label: reviewed (source-derived) pending. NOT VERIFIED (reserved for rig/binary rows).
 * Every expected value below is transcribed from the ReGameDLL_CS source (rehlds/ReGameDLL_CS,
 * regamedll/dlls, stock build: no REGAMEDLL_FIXES, no BUILD_LATEST_FIXES) or from a rig number
 * recorded in docs/fidelity-coverage.md. None comes from a replica constant. Where the replica
 * diverges, the case is pinned with it.fails and recorded in the row.
 */

// ---- 1.27 dry-fire: *_PrimaryAttack empty branch (click + GetNextAttackDelay(0.2)); ItemPostFrame (weapons.cpp:1073-1185)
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
describe('1.27 dry fire', () => {
  const PISTOLS_AND_RIFLES = [
    'm4a1',
    'ak47',
    'awp',
    'scout',
    'glock18',
    'usp',
    'deagle',
    'mp5',
    'm249',
    'famas',
  ]
  it.each(PISTOLS_AND_RIFLES)(
    '%s empty pull clicks, spends nothing, locks 0.2 s (20 frames)',
    (id) => {
      const g = newGun(id)
      g.ammo = 0
      const reserve = g.reserve
      expect(tryFire(g, fi(500))).toBeNull()
      expect(g.dryClickTick).toBe(500)
      expect(g.reserve).toBe(reserve)
      expect(g.reloadDoneTick).toBe(0)
      expect(g.nextFireTick - 500).toBeGreaterThanOrEqual(20)
      expect(g.nextFireTick - 500).toBeLessThanOrEqual(21)
    },
  )
  it('no second click inside the lock, and one every lock after (held auto trigger, 100 frames)', () => {
    const g = newGun('ak47')
    g.ammo = 0
    const clicks: number[] = []
    for (let t = 500; t < 600; t++) {
      tryFire(g, fi(t, { triggerEdge: t === 500 }))
      if (g.dryClickTick === t) clicks.push(t)
    }
    expect(clicks[0]).toBe(500)
    for (let k = 1; k < clicks.length; k++)
      expect((clicks[k] as number) - (clicks[k - 1] as number)).toBeGreaterThanOrEqual(20)
    expect(clicks.length).toBeGreaterThanOrEqual(4)
    expect(clicks.length).toBeLessThanOrEqual(5)
  })
  // Rig 12-04 (ledger): M4A1, trigger held through the last round, no reload while held.
  it('rig: the trigger held through the last round never starts a reload', () => {
    const g = newGun('m4a1')
    g.ammo = 1
    for (let t = 500; t < 800; t++) {
      tickGun(g, t)
      tryFire(g, fi(t, { triggerEdge: t === 500 }))
    }
    expect(g.ammo).toBe(0)
    expect(g.reloadDoneTick).toBe(0)
  })
  // Stock shotguns (wpn_m3.cpp:96-104, wpn_xm1014.cpp:96-102, BUILD_LATEST_FIXES off): an empty pull calls
  // Reload(), clicks if still empty, then sets the next attack to GetNextAttackDelay(1): a 1.0 s lock, not 0.2.
  it.each(['m3', 'xm1014'])('%s empty pull locks 1.0 s (100 frames)', (id) => {
    const g = newGun(id)
    g.ammo = 0
    tryFire(g, fi(500))
    expect(g.nextFireTick - 500).toBeGreaterThanOrEqual(100)
    expect(g.nextFireTick - 500).toBeLessThanOrEqual(101)
  })
  // Order matters (wpn_m3.cpp:96-104): Reload() runs FIRST (DefaultShotgunReload sets m_fInSpecialReload = 1), then the
  // next attack is overwritten to +1.0 s. The reload must therefore have started after the empty pull.
  it.each(['m3', 'xm1014'])(
    '%s empty pull starts the shell reload (shellState 1) when reserve remains',
    (id) => {
      const g = newGun(id)
      g.ammo = 0
      tryFire(g, fi(500))
      expect(g.shellState).toBe(1)
    },
  )
})

// ---- 1.121 armoury pickup: CArmoury::ArmouryTouch (weapons.cpp:2709-2729), armouryItemInfo (2656-2687)
const map = loadArena()
describe('1.121 armoury pickup', () => {
  const mk = () => {
    const g = new Game(map, 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    g.addPlayer(2, 'b', 'CT')
    g.step()
    return { g, a }
  }
  it('a primary armoury item is skipped while holding any primary (m_bHasPrimary), item stays', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.guns[1] = newGun('awp')
    a.move.pos = [...pk.pos]
    const ev = g.step()
    expect(a.guns[1]?.weaponId).toBe('awp')
    expect(ev.some((e) => e.t === 'pickup')).toBe(false)
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(true)
  })
  it('a pistol-only player takes the primary and the item is spent for the round', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('m4a1')
    expect(a.guns[1]?.ammo).toBe(30) // M4A1_DEFAULT_GIVE fills the clip
    expect(g.pickupAvailable(map.pickups.indexOf(pk))).toBe(false)
  })
  // GiveNamedItem fills only the clip (default give = clip size); GiveAmmo(60, "556Nato", 90) then adds 60 reserve.
  it('the armoury M4A1 arrives with 60 reserve, not the 90 max carry', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'm4a1') as (typeof map.pickups)[number]
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.reserve).toBe(60)
  })
  // ArmouryTouch: GiveNamedItem fills the clip, then GiveAmmo(giveAmount, ammo, maxRounds) adds min(give, max)
  // (weapons.cpp:2656-2670, stock items only: famas/sg550/galil/ump45/pistols are REGAMEDLL_ADD).
  it('the armoury reserve table matches armouryItemInfo', () => {
    const GIVE: Record<string, number> = {
      mp5: 60,
      tmp: 60,
      p90: 50,
      mac10: 60,
      ak47: 60,
      sg552: 60,
      m4a1: 60,
      aug: 60,
      scout: 30,
      g3sg1: 30,
      awp: 20,
      m3: 24,
      xm1014: 24,
      m249: 60,
    }
    for (const [id, give] of Object.entries(GIVE)) expect(armouryReserve(id), id).toBe(give)
  })
  it('the armoury AWP arrives with 20 reserve (max carry 30)', () => {
    const { g, a } = mk()
    const pk = map.pickups.find((p) => p.weapon === 'awp') as (typeof map.pickups)[number]
    a.move.pos = [...pk.pos]
    g.step()
    expect(a.guns[1]?.weaponId).toBe('awp')
    expect(a.guns[1]?.reserve).toBe(20)
  })
  it('item ids map to the ARMOURY_* enum order (weapons.h:81-94)', () => {
    const order = [
      'mp5',
      'tmp',
      'p90',
      'mac10',
      'ak47',
      'sg552',
      'm4a1',
      'aug',
      'scout',
      'g3sg1',
      'awp',
      'm3',
      'xm1014',
      'm249',
    ]
    const ents = (entities as { classname: string; item?: string }[]).filter(
      (e) => e.classname === 'armoury_entity',
    )
    const ids = new Set(ents.map((e) => Number(e.item)))
    for (const id of ids)
      if (id <= 13) expect(map.pickups.some((p) => p.weapon === order[id])).toBe(true)
  })
})
