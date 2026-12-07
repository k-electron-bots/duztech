import { TICK_RATE } from './constants'
import type { Vec3 } from './vec'

/**
 * Bot reload and rearm rules, from CCSBot::ReloadCheck (cs_bot_weapon.cpp:688-760) and the equip checks in
 * CCSBot::Update (cs_bot_update.cpp:540-552). [R] source-read.
 */
/** Reload the (non-empty) weapon only after this long without seeing an enemy. */
export const SAFE_RELOAD_WAIT_TICKS = 3 * TICK_RATE
/** ... and only at or below this clip fraction. */
export const RELOAD_AMMO_RATIO = 0.6
/** A bot on its pistol goes back to its primary after this long without seeing an enemy. */
export const SAFE_REARM_TICKS = 5 * TICK_RATE

/** minEquipInterval: DoEquip restarts a 5 s timer, and EquipPistol / EquipBestWeapon refuse while it runs. [R] */
export const MIN_EQUIP_TICKS = 5 * TICK_RATE
export const equipAllowed = (sinceEquip: number): boolean => sinceEquip >= MIN_EQUIP_TICKS

export interface ReloadView {
  /** Enemies still alive (GetEnemiesRemaining). 0 = no reload at all. */
  enemiesRemaining: number
  reloading: boolean
  clip: number
  clipMax: number
  isPistol: boolean
  isAwp: boolean
  /** The pistol slot holds a gun with any ammo (clip or reserve): IsPistolEmpty is false. */
  pistolHasAmmo: boolean
  skill: number
  /** In the attack state. */
  attacking: boolean
  /** Ticks since an enemy was last seen. */
  sinceSawEnemy: number
  /** equipAllowed(): the pistol swap is refused while the equip timer runs. Default true. */
  equipOk?: boolean
}

export type ReloadAction = 'none' | 'reload' | 'pistol'

export function reloadDecision(v: ReloadView): ReloadAction {
  if (v.enemiesRemaining === 0 || v.reloading || v.clipMax <= 0) return 'none'
  if (v.clip === 0) {
    // High-skill bots swap to the pistol instead of reloading in a fight.
    if (v.skill > 0.5 && v.attacking && !v.isPistol && v.pistolHasAmmo) {
      // EquipPistol is throttled, and ReloadCheck returns right after it either way: no reload this tick.
      return v.equipOk === false ? 'none' : 'pistol'
    }
  } else if (v.sinceSawEnemy > SAFE_RELOAD_WAIT_TICKS && v.clip / v.clipMax <= RELOAD_AMMO_RATIO) {
    // ... and use up the clip in a fight rather than top it up.
    if (v.skill > 0.5 && v.attacking) return 'none'
  } else {
    return 'none'
  }
  // The AWP is only reloaded when completely empty.
  if (v.isAwp && v.clip !== 0) return 'none'
  return 'reload'
}

/** Back to the primary weapon: on the pistol, not reloading, primary has ammo, and no enemy seen for 5 s. */
export function shouldRearm(
  onPistol: boolean,
  reloading: boolean,
  primaryHasAmmo: boolean,
  sinceSawEnemy: number,
  equipOk = true,
): boolean {
  return equipOk && !reloading && onPistol && primaryHasAmmo && sinceSawEnemy > SAFE_REARM_TICKS
}

/** Hide-to-reload retreat (ReloadCheck tail, cs_bot_weapon.cpp:738-757). [R] source-read. */
/** hideChance = 25 + 100 x skill (above 0.75 skill the bot always tries to hide). */
export const HIDE_CHANCE_BASE = 25
export const HIDE_CHANCE_SKILL = 100
/** The spot search runs only within 5 s of the last enemy sighting (safeTime). */
export const HIDE_SAFE_TICKS = 5 * TICK_RATE
/** FindNearbyRetreatSpot maxRange (cs_bot.cpp:877). */
export const RETREAT_RANGE = 1000
/** IsSpotOccupied closeRange (nav_area.cpp:3125-3136). */
export const SPOT_OCCUPIED_RANGE = 75
/** UTIL_IsVisibleToTeam traces to the spot + HalfHumanHeight (cs_bot.h:1521, nav.h:38). */
export const SPOT_EYE_Z = 36

/**
 * The gate chain of the hide-to-reload retreat, in the source's order: recently-seen nearby enemies
 * gate the whole block (GetNearbyEnemyCount = min(enemiesRemaining, the watch list's recent enemies));
 * the hideChance roll (RANDOM_FLOAT(0, 100) < 25 + 100 x skill, strict) is consumed whenever the bot
 * is not already hiding (the replica has no Hide state, so always); the spot search runs only within
 * 5 s of the last sighting. Returns true when the source would search for a retreat spot.
 */
export function hideToReloadWantsSpot(
  nearbyEnemies: number,
  skill: number,
  sinceSawEnemy: number,
  roll: () => number,
): boolean {
  if (nearbyEnemies <= 0) return false
  if (roll() * 100 >= HIDE_CHANCE_BASE + HIDE_CHANCE_SKILL * skill) return false
  return sinceSawEnemy < HIDE_SAFE_TICKS
}

/**
 * IsSpotOccupied (nav_area.cpp:3125-3137, UTIL_GetClosestPlayer bot_util.cpp:290-319): a spot is
 * occupied when the closest LIVING player to it is not the bot itself and is within 75 u (strict).
 * The bot standing on the spot does not occupy it; a dead player is never the closest.
 */
export function spotOccupied(
  candidates: readonly { pos: Vec3; isSelf: boolean }[],
  pos: Vec3,
): boolean {
  let best = Number.POSITIVE_INFINITY
  let closestIsSelf = false
  for (const c of candidates) {
    const d = Math.hypot(c.pos[0] - pos[0], c.pos[1] - pos[1], c.pos[2] - pos[2])
    if (d < best) {
      best = d
      closestIsSelf = c.isSelf
    }
  }
  return !closestIsSelf && best < SPOT_OCCUPIED_RANGE
}

/**
 * The third filter of CollectRetreatSpotsFunctor (cs_bot.h:1521-1523): UTIL_GetClosestPlayer(spot) (bot_util.cpp:290-319)
 * scans every LIVING player of either team, the bot itself included (no self exclusion), by 3D distance with a strict
 * < (the first in index order wins a tie); the spot is dropped when that player is on the other team. With no living
 * player the owner is null and the spot is kept. The caller lists living players in index order.
 */
export function spotClosestToEnemy(
  candidates: readonly { pos: Vec3; isEnemy: boolean }[],
  pos: Vec3,
): boolean {
  let best = Number.POSITIVE_INFINITY
  let enemy = false
  for (const c of candidates) {
    const d = Math.hypot(c.pos[0] - pos[0], c.pos[1] - pos[1], c.pos[2] - pos[2])
    if (d < best) {
      best = d
      enemy = c.isEnemy
    }
  }
  return enemy
}

/** A nav area as the retreat-spot search needs it (see NavAreaDef in maps/arena.ts). */
export interface ReachArea {
  id: number
  lo: Vec3
  hi: Vec3
  conns: number[][]
}

/** 2D distance from a point to an area's box (GetClosestPointOnArea, the z part is dropped by Make2D). */
const closest2d = (a: ReachArea, p: Vec3): number => {
  const x = Math.min(Math.max(p[0], a.lo[0]), a.hi[0])
  const y = Math.min(Math.max(p[1], a.lo[1]), a.hi[1])
  return Math.hypot(x - p[0], y - p[1])
}
const centre = (a: ReachArea): Vec3 => [
  (a.lo[0] + a.hi[0]) / 2,
  (a.lo[1] + a.hi[1]) / 2,
  (a.lo[2] + a.hi[2]) / 2,
]

/**
 * The area a bot stands in (the source's last known area, GetNavArea): the box containing its feet in 2D, the one whose
 * floor is nearest in z when areas overlap; with none, the nearest box in 2D. [U] stand-in for UpdateLastKnownArea.
 */
export function areaAt(areas: readonly ReachArea[], pos: Vec3): ReachArea | null {
  let best: ReachArea | null = null
  let bestKey = Number.POSITIVE_INFINITY
  for (const a of areas) {
    const d2 = closest2d(a, pos)
    const dz = Math.abs((a.lo[2] + a.hi[2]) / 2 - pos[2])
    const key = d2 > 0 ? 1e6 + d2 : dz
    if (key < bestKey) {
      bestKey = key
      best = a
    }
  }
  return best
}

/**
 * SearchSurroundingAreas (nav_area.h:927-961, :964+) from the bot's area: breadth-first over the four connection lists; an
 * unmarked neighbour is added when its closest point is within maxRange of the bot in 2D AND the centre-to-centre distance
 * along the first-found parent chain is at most 1.5 x maxRange ("some fudge due to large size areas"). The start area is
 * always visited. Returns the visited area ids. [R] source-read, replayed against the oracle's 93 retreat calls.
 */
export function areasInReach(
  areas: readonly ReachArea[],
  start: ReachArea,
  pos: Vec3,
  maxRange: number,
): Set<number> {
  const byId = new Map<number, ReachArea>()
  for (const a of areas) byId.set(a.id, a)
  const marked = new Set<number>([start.id])
  const cost = new Map<number, number>([[start.id, 0]])
  const out = new Set<number>([start.id])
  const queue: ReachArea[] = [start]
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i] as ReachArea
    const cu = centre(u)
    for (const dir of u.conns) {
      for (const id of dir) {
        const v = byId.get(id)
        if (!v || marked.has(id)) continue
        marked.add(id)
        if (closest2d(v, pos) < maxRange) {
          const cv = centre(v)
          const d = (cost.get(u.id) ?? 0) + Math.hypot(cv[0] - cu[0], cv[1] - cu[1], cv[2] - cu[2])
          cost.set(id, d)
          if (d <= 1.5 * maxRange) {
            queue.push(v)
            out.add(id)
          }
        }
      }
    }
  }
  return out
}

/** The hiding spots of every area the search reaches, in BFS area order (the order within an area is the export's). */
export function spotsInReach(
  areas: readonly ReachArea[],
  spots: readonly Vec3[],
  spotAreas: readonly number[],
  pos: Vec3,
  startArea: ReachArea | null,
  maxRange: number,
): Vec3[] {
  const start = startArea ?? areaAt(areas, pos)
  if (!start) return []
  const reach = areasInReach(areas, start, pos, maxRange)
  const out: Vec3[] = []
  // BFS area order (the Set keeps insertion order), then the export's order within an area: the order the source collects
  // in, so a random pick index lines up with it.
  for (const id of reach)
    for (let i = 0; i < spots.length; i++) if (spotAreas[i] === id) out.push(spots[i] as Vec3)
  return out
}

/**
 * FindNearbyRetreatSpot (cs_bot.cpp:874-890, CollectRetreatSpotsFunctor cs_bot.h:1485-1530), flattened
 * to a spot list: the source walks the nav areas' hiding-spot lists in BFS order and keeps the first
 * 256 (the order only matters past 256 spots); spots are dropped beyond maxRange (strict >), when a
 * player stands within 75 u (IsSpotOccupied), or when an enemy eye can see the spot at +36 z
 * (UTIL_IsVisibleToTeam), or when the closest living player to the spot is an enemy (spotClosestToEnemy). One of the survivors is picked at random (RANDOM_LONG(0, count - 1)).
 */
export function findNearbyRetreatSpot(
  spots: readonly Vec3[],
  origin: Vec3,
  occupied: (pos: Vec3) => boolean,
  visibleToEnemy: (pos: Vec3) => boolean,
  closestToEnemy: (pos: Vec3) => boolean,
  pick: (count: number) => number,
): Vec3 | null {
  const collected: Vec3[] = []
  for (const s of spots) {
    const d = Math.hypot(s[0] - origin[0], s[1] - origin[1], s[2] - origin[2])
    if (d > RETREAT_RANGE) continue
    if (occupied(s)) continue
    if (visibleToEnemy([s[0], s[1], s[2] + SPOT_EYE_Z])) continue
    if (closestToEnemy(s)) continue
    collected.push(s)
  }
  if (collected.length === 0) return null
  return collected[pick(collected.length)]
}

/**
 * CCSBot::Update's equip checks (cs_bot_update.cpp:533-544) with EquipBestWeapon / DoEquip (cs_bot_weapon.cpp:415-470). [R] source-read,
 * row 1.221. When the bot is not safe and either the active weapon is out of ammo (clip 0 and no reserve, CBot::IsActiveWeaponOutOfAmmo,
 * a clip below 0 such as the knife never counts) or it holds the knife, EquipBestWeapon picks the primary if it has any ammo (clip not 0
 * or reserve above 0, HasAnyAmmo), else the pistol if it has any, else the knife. It is throttled by the 5 s equip timer, which only a
 * successful primary or pistol DoEquip restarts. There is no skill gate and no enemy-visible gate.
 */
export interface EquipView {
  safe: boolean
  /** The active weapon is out of ammo (clip 0, reserve 0). */
  activeOutOfAmmo: boolean
  usingKnife: boolean
  primaryAny: boolean
  pistolAny: boolean
  equipOk: boolean
}
export type EquipChoice = 'none' | 'primary' | 'pistol' | 'knife'
export function equipBestDecision(v: EquipView): EquipChoice {
  if (v.safe || !(v.activeOutOfAmmo || v.usingKnife) || !v.equipOk) return 'none'
  if (v.primaryAny) return 'primary'
  if (v.pistolAny) return 'pistol'
  return 'knife'
}
