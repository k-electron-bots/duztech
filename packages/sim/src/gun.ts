import { DT, MOVING_THRESHOLD, TICK_RATE } from './constants'
import { type Rng, bulletSpread } from './rng'
import { type Vec3, forwardOf, norm, rightOf, upOf } from './vec'
import { type WeaponDef, weapon } from './weapons'

export interface GunState {
  weaponId: string
  ammo: number
  reserve: number
  nextFireTick: number
  reloadDoneTick: number // 0 = not reloading
  shots: number // consecutive-shot counter (fractional while decaying)
  lastShotTick: number
  acc: number // reference accuracy value (weapons with accModel); 0 otherwise
  lastFire: number // sim seconds of the previous shot; 0 = never fired (accModel)
  punchPitch: number // degrees, positive = view kicked up
  punchYaw: number
  yawDir: 1 | -1
  scoped: number // 0 = unscoped, else index+1 into scope list
  silenced: boolean // silencer fitted (weapons with a silencer)
}

export function newGun(id: string): GunState {
  const w = weapon(id)
  return {
    weaponId: id,
    ammo: w.mag,
    reserve: w.reserve,
    nextFireTick: 0,
    reloadDoneTick: 0,
    shots: 0,
    lastShotTick: -1000,
    acc: w.accModel?.init ?? 0,
    lastFire: 0,
    punchPitch: 0,
    punchYaw: 0,
    yawDir: 1,
    scoped: 0,
    silenced: false,
  }
}

export interface FireInput {
  tick: number
  seed: number // 0-255, from the client command; drives the reference spread draws
  speed2d: number
  onGround: boolean
  ducked: boolean
  yaw: number
  pitch: number
  trigger: boolean // held
  triggerEdge: boolean // pressed this tick
  rng: Rng
}

/** Silencer attach/detach (secondary attack): flips the mode and blocks firing for the toggle time. */
export function toggleSilencer(g: GunState, tick: number): boolean {
  const w = weapon(g.weaponId)
  if (!w.silencer || g.reloadDoneTick || tick < g.nextFireTick) return false
  g.silenced = !g.silenced
  g.nextFireTick = tick + Math.round(w.silencer.toggleSeconds * TICK_RATE)
  return true
}

/** Damage in the gun's current mode. */
export function currentDamage(w: WeaponDef, g: Pick<GunState, 'silenced'>): number {
  return g.silenced && w.silencer ? w.silencer.damage : w.damage
}

const DECAY_DELAY_TICKS = Math.round(0.4 * TICK_RATE)
const DECAY_SECONDS_PER_SHOT = 0.0225

export function startReload(g: GunState, tick: number): boolean {
  const w = weapon(g.weaponId)
  if (g.reloadDoneTick || w.mag === 0 || g.ammo >= w.mag || g.reserve <= 0) return false
  g.reloadDoneTick = tick + Math.round(w.reload * TICK_RATE)
  g.scoped = 0
  return true
}

export function cycleScope(g: GunState): void {
  const w = weapon(g.weaponId)
  if (!w.scope) return
  g.scoped = g.scoped >= w.scope.length ? 0 : g.scoped + 1
}

/** Per-tick housekeeping: reload completion, accuracy and punch recovery. */
export function tickGun(g: GunState, tick: number): void {
  const w = weapon(g.weaponId)
  if (g.reloadDoneTick && tick >= g.reloadDoneTick) {
    const take = Math.min(w.mag - g.ammo, g.reserve)
    g.ammo += take
    g.reserve -= take
    g.reloadDoneTick = 0
  }
  if (g.shots > 0 && tick - g.lastShotTick > DECAY_DELAY_TICKS) {
    g.shots = Math.max(0, g.shots - DT / DECAY_SECONDS_PER_SHOT)
  }
  const len = Math.hypot(g.punchPitch, g.punchYaw)
  if (len > 0) {
    const dec = (10 + len * 0.5) * DT // reference PM_DropPunchAngle: len -= (10 + len*0.5) * frametime (VERIFIED, USP replay)
    const k = Math.max(0, len - dec) / len
    g.punchPitch *= k
    g.punchYaw *= k
  }
}

/** Shot-count accuracy factor relative to the first shot (1 = best). */
export function accuracyFactor(w: WeaponDef, shots: number): number {
  if (w.cls === 'shotgun' || w.cls === 'knife') return 1
  if (w.cls === 'sniper' && !w.auto) return 1
  const acc = Math.min(w.accCap, 0.35 + shots ** 3 / 200)
  return acc / 0.35
}

/** Current spread half-width in unit-direction space. Walking (<140 u/s) counts as standing. */
export function currentSpread(
  w: WeaponDef,
  g: GunState,
  i: Pick<FireInput, 'speed2d' | 'onGround' | 'ducked'>,
): number {
  let base = w.spreadStand
  if (!i.onGround) base = w.spreadAir
  else if (i.speed2d > MOVING_THRESHOLD) base = w.spreadMove
  else if (i.ducked && w.cls === 'sniper') base = 0
  else if (i.ducked && w.id === 'deagle') base *= 0.85
  // VERIFIED for glock (reverse-engineered + harness): spread = k * (1 - acc).
  // The reference treats any velocity > 0 as moving for this weapon class.
  if (w.accModel) {
    const m = w.accModel
    const m2 = g.silenced && w.silencer ? w.silencer : m
    const k = !i.onGround ? m2.kAir : i.speed2d > 0 ? m2.kMove : i.ducked ? m2.kDuck : m2.kStand
    return k * (1 - g.acc)
  }
  let s = base * accuracyFactor(w, g.shots)
  if (w.cls === 'sniper' && w.scope && g.scoped === 0) s += 0.08
  return s
}

/**
 * Try to fire. Returns the pellet ray directions (unit vectors) if a shot left the
 * barrel this tick, else null.
 */
export function tryFire(g: GunState, i: FireInput): Vec3[] | null {
  const w = weapon(g.weaponId)
  if (g.reloadDoneTick) return null
  if (!i.trigger) return null
  if (!w.auto && !i.triggerEdge) return null
  if (i.tick < g.nextFireTick) return null
  if (w.mag > 0 && g.ammo <= 0) {
    startReload(g, i.tick)
    return null
  }
  const spread = currentSpread(w, g, i)
  const pitch = i.pitch - g.punchPitch
  const yaw = i.yaw + g.punchYaw
  const f = forwardOf(yaw, pitch)
  const r = rightOf(yaw)
  const u = upOf(yaw, pitch)
  const rays: Vec3[] = []
  for (let p = 0; p < w.pellets; p++) {
    const [sx, sy] = bulletSpread(i.seed + p * 4)
    rays.push(
      norm([
        f[0] + (r[0] * sx + u[0] * sy) * spread,
        f[1] + (r[1] * sx + u[1] * sy) * spread,
        f[2] + (r[2] * sx + u[2] * sy) * spread,
      ]),
    )
  }
  if (w.mag > 0) g.ammo--
  g.nextFireTick = i.tick + Math.max(1, Math.round((60 / w.rpm) * TICK_RATE))
  g.lastShotTick = i.tick
  g.shots += 1
  // VERIFIED (reverse-engineered + harness): accuracy update runs AFTER the shot's
  // spread was computed, so the first two shots fire at the initial accuracy.
  if (w.accModel) {
    const m = w.accModel
    const t = i.tick * DT
    if (g.lastFire > 0) {
      g.acc -= (m.decayConst - (t - g.lastFire)) * m.decayRate
      g.acc = Math.min(m.max, Math.max(m.min, g.acc))
    }
    g.lastFire = t
  }
  if (w.flatKick) {
    g.punchPitch += w.recoil
    return rays
  }
  const kick = w.recoil * (i.ducked ? 0.9 : 1) * (1 + Math.min(g.shots, 10) * 0.1)
  g.punchPitch = Math.min(g.punchPitch + kick, w.recoilMax)
  if (i.rng.next() < 1 / 9) g.yawDir = g.yawDir === 1 ? -1 : 1
  g.punchYaw = Math.max(
    -w.recoilMax / 2,
    Math.min(w.recoilMax / 2, g.punchYaw + g.yawDir * w.recoil * 0.3),
  )
  if (w.cls === 'sniper' && !w.auto) g.scoped = 0
  return rays
}
