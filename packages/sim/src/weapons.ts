/**
 * reference game weapon table. Price, damage, magazine, reserve, RPM, move speed, armor
 * penetration: a public weapon-stats database (verified Dec 2 2026), except M4A1,
 * Dual Elites damage/speed, which are [R]. Reload times, range modifiers, spread
 * and recoil constants are [R] (recalled reference implementation values), tune by feel.
 */
export type WeaponClass = 'pistol' | 'smg' | 'rifle' | 'sniper' | 'shotgun' | 'lmg' | 'knife'
export type Team = 'T' | 'CT' | 'both'

export interface WeaponDef {
  id: string
  name: string
  cls: WeaponClass
  team: Team
  slot: 1 | 2 | 3
  price: number
  damage: number
  pellets: number
  mag: number
  reserve: number
  rpm: number
  speed: number // max run speed while held
  armorRatio: number // fraction of damage that bypasses armor absorb (armor penetration)
  rangeMod: number // damage *= rangeMod ^ (dist/500) [R]
  reload: number // seconds [R]
  auto: boolean
  // spread at first shot (unit-direction half-width), scaled by shot-count accuracy
  spreadStand: number
  spreadMove: number
  spreadAir: number
  accCap: number // cap on shot-count accuracy factor (legacy curve, UNVERIFIED)
  // Reference accuracy mechanism (VERIFIED for glock via reverse-engineered server
  // sources + differential harness): spread = k * (1 - acc); after each shot,
  // acc -= (decayConst - dtSinceLastShot) * decayRate, clamped to [min, max].
  // Firing under decayConst seconds apart degrades accuracy; pausing longer restores it.
  accModel?: {
    init: number
    min: number
    max: number
    decayConst: number // seconds
    decayRate: number
    kStand: number
    kDuck: number
    kMove: number
    kAir: number
  }
  /**
   * Attachable silencer (USP). Toggling is the secondary attack: it blocks firing for
   * toggleSeconds, swaps damage and the spread factors, and removes the muzzle flash.
   */
  silencer?: {
    damage: number
    toggleSeconds: number
    kStand: number
    kDuck: number
    kMove: number
    kAir: number
  }
  /** Flat vertical view punch (reference KickBack(up,0,0,0,0,0,0)): +recoil pitch per shot, no lateral, no cap. */
  flatKick?: boolean
  recoil: number // view punch pitch degrees per shot [R]
  recoilMax: number
  scope?: number[] // fov list for scoped weapons
  verified: boolean
}

const W = (
  d: Partial<WeaponDef> &
    Pick<
      WeaponDef,
      | 'id'
      | 'name'
      | 'cls'
      | 'team'
      | 'slot'
      | 'price'
      | 'damage'
      | 'mag'
      | 'reserve'
      | 'rpm'
      | 'speed'
      | 'armorRatio'
    >,
): WeaponDef => ({
  pellets: 1,
  rangeMod: 0.98,
  reload: 2.2,
  auto: true,
  spreadStand: 0.0055,
  spreadMove: 0.054,
  spreadAir: 0.12,
  accCap: 1.25,
  recoil: 1.0,
  recoilMax: 8,
  verified: true,
  ...d,
})

export const WEAPONS: WeaponDef[] = [
  W({
    id: 'knife',
    name: 'Knife',
    cls: 'knife',
    team: 'both',
    slot: 3,
    price: 0,
    damage: 20,
    mag: 0,
    reserve: 0,
    rpm: 120,
    speed: 250,
    armorRatio: 0.85,
    auto: false,
    reload: 0,
    recoil: 0,
    recoilMax: 0,
    spreadStand: 0,
    spreadMove: 0,
    spreadAir: 0,
  }),
  W({
    id: 'glock18',
    name: 'Glock-18',
    cls: 'pistol',
    team: 'T',
    slot: 2,
    price: 400,
    damage: 25, // VERIFIED (harness: 23/18/13 at 128/512/1024u, chest+arm)
    mag: 20,
    reserve: 120,
    rpm: 400, // VERIFIED: semi cycle 0.15s (reference: 0.2 - 0.05 semi adjustment; measured 16 frames includes 2-frame press-edge quantization)
    speed: 250,
    armorRatio: 0.5, // VERIFIED (harness: chest 17.99 -> 9 hp, armor 100->95, matches ratio 0.5)
    rangeMod: 0.75, // VERIFIED (harness: corrected fit, 0.725 was a mis-fit that agreed at 128/512/1024u only without the floor step)
    reload: 2.2, // UNVERIFIED
    auto: false,
    spreadStand: 0.01, // UNVERIFIED
    spreadMove: 0.06, // UNVERIFIED
    spreadAir: 0.1, // UNVERIFIED
    accCap: 2.5, // UNVERIFIED
    // VERIFIED (reverse-engineered server sources, confirmed by differential harness):
    // standing spread sequence 0.01/0.01/0.0143/0.0185/0.0228/0.0271/0.0313/0.0356,
    // cap 0.04, pause-recovery curve reproduced across 4 pause lengths.
    accModel: {
      init: 0.9,
      min: 0.6,
      max: 0.9,
      decayConst: 0.325,
      decayRate: 0.275,
      kStand: 0.1,
      kDuck: 0.075,
      kMove: 0.165,
      kAir: 1.0,
    },
    recoil: 0, // VERIFIED: reference view punch stays 0.00000 under sustained fire
    recoilMax: 0,
  }),
  W({
    id: 'usp',
    name: 'USP',
    cls: 'pistol',
    team: 'CT',
    slot: 2,
    price: 500,
    damage: 34, // VERIFIED (harness, spec 003 slice 2c: 34 unsilenced)
    mag: 12,
    reserve: 100,
    rpm: 400, // VERIFIED: 15-frame semi cycle (0.15 s) both modes
    speed: 250, // [R] source-extracted; not measurable on fake clients
    armorRatio: 0.5,
    rangeMod: 0.79, // VERIFIED, both modes
    reload: 2.7, // [R] harness confirmation pending
    auto: false,
    spreadStand: 0.008,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    // VERIFIED (harness, Dec 3 2026, m_flAccuracy readout): acc starts 0.92, shot 1 fires
    // at 0.92, then decays ~0.036/shot at 16-17 frame cadence to the 0.60 floor; fire with
    // the current acc, then update. Cones are factor * (1 - acc), all measured draws inside.
    // Duck factors 0.08 / 0.125 are verified per the issue #4 harness comment.
    accModel: {
      init: 0.92,
      min: 0.6,
      max: 0.92,
      decayConst: 0.3,
      decayRate: 0.275,
      kStand: 0.1,
      kDuck: 0.08,
      kMove: 0.225,
      kAir: 1.2,
    },
    // VERIFIED silenced: damage 30, toggle 3.0 s (stock binary), stand 0.15, duck 0.125.
    // Silenced move 0.25 and air 1.3 are source-read, not harness-measured.
    silencer: {
      damage: 30,
      toggleSeconds: 3.0,
      kStand: 0.15,
      kDuck: 0.125,
      kMove: 0.25,
      kAir: 1.3,
    },
    // VERIFIED: KickBack(2.0,0,0,0,0,0,0) flat punch; shot 1 -2.00 growing to -4.32 by shot 12 at 16f cadence.
    flatKick: true,
    recoil: 2.0,
    recoilMax: 0,
  }),
  W({
    id: 'p228',
    name: 'P228',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 600,
    damage: 32,
    mag: 13,
    reserve: 52,
    rpm: 400,
    speed: 250,
    armorRatio: 0.525,
    rangeMod: 0.8,
    reload: 2.7,
    auto: false,
    spreadStand: 0.009,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 1.2,
    recoilMax: 5,
  }),
  W({
    id: 'deagle',
    name: 'Desert Eagle',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 650,
    damage: 54,
    mag: 7,
    reserve: 35,
    rpm: 267,
    speed: 250,
    armorRatio: 0.93,
    rangeMod: 0.81,
    reload: 2.2,
    auto: false,
    spreadStand: 0.01,
    spreadMove: 0.08,
    spreadAir: 0.12,
    accCap: 4.5,
    recoil: 4.0,
    recoilMax: 10,
  }),
  W({
    id: 'elites',
    name: 'Dual Elites',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 800,
    damage: 36,
    mag: 30,
    reserve: 120,
    rpm: 750,
    speed: 250,
    armorRatio: 0.525,
    rangeMod: 0.75,
    reload: 4.5,
    auto: false,
    spreadStand: 0.01,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 1.2,
    recoilMax: 5,
  }),
  W({
    id: 'fiveseven',
    name: 'Five-SeveN',
    cls: 'pistol',
    team: 'CT',
    slot: 2,
    price: 750,
    damage: 32,
    mag: 20,
    reserve: 100,
    rpm: 400,
    speed: 250,
    armorRatio: 0.91,
    rangeMod: 0.885,
    reload: 2.7,
    auto: false,
    spreadStand: 0.008,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 1.1,
    recoilMax: 5,
  }),
  W({
    id: 'm3',
    name: 'M3 Super 90',
    cls: 'shotgun',
    team: 'both',
    slot: 1,
    price: 1700,
    damage: 26,
    pellets: 9,
    mag: 8,
    reserve: 32,
    rpm: 68,
    speed: 220,
    armorRatio: 0.5,
    rangeMod: 0.7,
    reload: 0.55,
    auto: false,
    spreadStand: 0.04,
    spreadMove: 0.04,
    spreadAir: 0.04,
    accCap: 1,
    recoil: 6,
    recoilMax: 6,
  }),
  W({
    id: 'xm1014',
    name: 'XM1014',
    cls: 'shotgun',
    team: 'both',
    slot: 1,
    price: 3000,
    damage: 22,
    pellets: 6,
    mag: 7,
    reserve: 32,
    rpm: 200,
    speed: 220,
    armorRatio: 0.5,
    rangeMod: 0.7,
    reload: 0.5,
    auto: false,
    spreadStand: 0.045,
    spreadMove: 0.045,
    spreadAir: 0.045,
    accCap: 1,
    recoil: 4,
    recoilMax: 6,
  }),
  W({
    id: 'mac10',
    name: 'MAC-10',
    cls: 'smg',
    team: 'T',
    slot: 1,
    price: 1400,
    damage: 29,
    mag: 30,
    reserve: 100,
    rpm: 750,
    speed: 250,
    armorRatio: 0.575,
    rangeMod: 0.82,
    reload: 3.2,
    spreadStand: 0.015,
    spreadMove: 0.07,
    spreadAir: 0.13,
    accCap: 1.6,
    recoil: 0.9,
    recoilMax: 6,
  }),
  W({
    id: 'tmp',
    name: 'TMP',
    cls: 'smg',
    team: 'CT',
    slot: 1,
    price: 1250,
    damage: 26,
    mag: 30,
    reserve: 120,
    rpm: 857,
    speed: 250,
    armorRatio: 0.5,
    rangeMod: 0.85,
    reload: 2.1,
    spreadStand: 0.012,
    spreadMove: 0.065,
    spreadAir: 0.12,
    accCap: 1.6,
    recoil: 0.8,
    recoilMax: 6,
  }),
  W({
    id: 'mp5',
    name: 'MP5 Navy',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 1500,
    damage: 26,
    mag: 30,
    reserve: 120,
    rpm: 750,
    speed: 250,
    armorRatio: 0.5,
    rangeMod: 0.84,
    reload: 2.6,
    spreadStand: 0.01,
    spreadMove: 0.06,
    spreadAir: 0.12,
    accCap: 1.5,
    recoil: 0.8,
    recoilMax: 5,
  }),
  W({
    id: 'ump45',
    name: 'UMP-45',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 1700,
    damage: 30,
    mag: 25,
    reserve: 100,
    rpm: 571,
    speed: 250,
    armorRatio: 0.625,
    rangeMod: 0.82,
    reload: 3.5,
    spreadStand: 0.011,
    spreadMove: 0.06,
    spreadAir: 0.12,
    accCap: 1.5,
    recoil: 0.9,
    recoilMax: 5,
  }),
  W({
    id: 'p90',
    name: 'P90',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 2350,
    damage: 26,
    mag: 50,
    reserve: 100,
    rpm: 857,
    speed: 245,
    armorRatio: 0.5,
    rangeMod: 0.85,
    reload: 3.3,
    spreadStand: 0.012,
    spreadMove: 0.05,
    spreadAir: 0.11,
    accCap: 1.5,
    recoil: 0.8,
    recoilMax: 6,
  }),
  W({
    id: 'galil',
    name: 'Galil',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 2000,
    damage: 30,
    mag: 35,
    reserve: 90,
    rpm: 666,
    speed: 215,
    armorRatio: 0.775,
    rangeMod: 0.98,
    reload: 2.5,
    accCap: 1.25,
    recoil: 1.0,
  }),
  W({
    id: 'famas',
    name: 'FAMAS',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 2250,
    damage: 30,
    mag: 25,
    reserve: 90,
    rpm: 666,
    speed: 220,
    armorRatio: 0.7,
    rangeMod: 0.96,
    reload: 3.3,
    recoil: 0.95,
  }),
  W({
    id: 'ak47',
    name: 'AK-47',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 2500,
    damage: 36,
    mag: 30,
    reserve: 90,
    rpm: 600,
    speed: 221,
    armorRatio: 0.775,
    rangeMod: 0.98,
    reload: 2.45,
    accCap: 1.25,
    recoil: 1.0,
  }),
  W({
    id: 'm4a1',
    name: 'M4A1',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 3100,
    damage: 33,
    mag: 30,
    reserve: 90,
    rpm: 666,
    speed: 230,
    armorRatio: 0.7,
    rangeMod: 0.97,
    reload: 3.05,
    accCap: 1.0,
    recoil: 0.9,
    spreadStand: 0.005,
    verified: false,
  }),
  W({
    id: 'sg552',
    name: 'SG 552',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 3500,
    damage: 33,
    mag: 30,
    reserve: 90,
    rpm: 666,
    speed: 210,
    armorRatio: 0.775,
    rangeMod: 0.98,
    reload: 3.0,
    scope: [55],
    recoil: 0.95,
  }),
  W({
    id: 'aug',
    name: 'AUG',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 3500,
    damage: 32,
    mag: 30,
    reserve: 90,
    rpm: 666,
    speed: 221,
    armorRatio: 0.9,
    rangeMod: 0.96,
    reload: 3.3,
    scope: [55],
    recoil: 0.9,
  }),
  W({
    id: 'scout',
    name: 'Scout',
    cls: 'sniper',
    team: 'both',
    slot: 1,
    price: 2750,
    damage: 75,
    mag: 10,
    reserve: 90,
    rpm: 48,
    speed: 260,
    armorRatio: 0.85,
    rangeMod: 0.98,
    reload: 2.0,
    auto: false,
    spreadStand: 0.007,
    spreadMove: 0.07,
    spreadAir: 0.2,
    accCap: 1,
    recoil: 2.0,
    recoilMax: 4,
    scope: [40, 15],
  }),
  W({
    id: 'awp',
    name: 'AWP',
    cls: 'sniper',
    team: 'both',
    slot: 1,
    price: 4750,
    damage: 115,
    mag: 10,
    reserve: 30,
    rpm: 41,
    speed: 200,
    armorRatio: 0.975,
    rangeMod: 0.99,
    reload: 2.5,
    auto: false,
    spreadStand: 0.001,
    spreadMove: 0.25,
    spreadAir: 0.85,
    accCap: 1,
    recoil: 3.0,
    recoilMax: 5,
    scope: [40, 10],
  }),
  W({
    id: 'g3sg1',
    name: 'G3SG1',
    cls: 'sniper',
    team: 'T',
    slot: 1,
    price: 5000,
    damage: 80,
    mag: 20,
    reserve: 90,
    rpm: 240,
    speed: 210,
    armorRatio: 0.825,
    rangeMod: 0.98,
    reload: 3.5,
    auto: true,
    spreadStand: 0.006,
    spreadMove: 0.1,
    spreadAir: 0.3,
    accCap: 1.5,
    recoil: 1.5,
    recoilMax: 6,
    scope: [40, 15],
  }),
  W({
    id: 'sg550',
    name: 'SG 550',
    cls: 'sniper',
    team: 'CT',
    slot: 1,
    price: 4200,
    damage: 70,
    mag: 30,
    reserve: 90,
    rpm: 240,
    speed: 210,
    armorRatio: 0.825,
    rangeMod: 0.98,
    reload: 3.35,
    auto: true,
    spreadStand: 0.006,
    spreadMove: 0.1,
    spreadAir: 0.3,
    accCap: 1.5,
    recoil: 1.3,
    recoilMax: 6,
    scope: [40, 15],
  }),
  W({
    id: 'm249',
    name: 'M249',
    cls: 'lmg',
    team: 'both',
    slot: 1,
    price: 5750,
    damage: 32,
    mag: 100,
    reserve: 200,
    rpm: 750,
    speed: 195,
    armorRatio: 0.8,
    rangeMod: 0.97,
    reload: 5.7,
    accCap: 1.5,
    recoil: 1.0,
    recoilMax: 9,
    spreadStand: 0.006,
  }),
]

const byId = new Map(WEAPONS.map((w) => [w.id, w]))
export function weapon(id: string): WeaponDef {
  const w = byId.get(id)
  if (!w) throw new Error(`unknown weapon ${id}`)
  return w
}
/** armoury_entity item ids (reference implementation ArmouryItemPack, twhl.info) -> weapon ids. */
export const ARMOURY_ITEMS: Record<number, string> = {
  0: 'mp5',
  1: 'tmp',
  2: 'p90',
  3: 'mac10',
  4: 'ak47',
  5: 'sg552',
  6: 'm4a1',
  7: 'aug',
  8: 'scout',
  9: 'g3sg1',
  10: 'awp',
  11: 'm3',
  12: 'xm1014',
  13: 'm249',
}
