import { EYE_DUCK, EYE_STAND, HULL_DUCK, HULL_HALF, HULL_STAND } from './constants'
import type { Vec3 } from './vec'
import { type Box, type RayWorld, rayBox } from './world'
import type { WeaponDef } from './weapons'

export type HitGroup = 'head' | 'chest' | 'stomach' | 'legs'
export const HIT_MULT: Record<HitGroup, number> = { head: 4, chest: 1, stomach: 1.25, legs: 0.75 } // all VERIFIED (harness hitgroup runs: head 4x, stomach 1.25x, legs 0.75x, arms 1x)

export interface Body {
  id: number
  pos: Vec3 // feet center
  ducked: boolean
  health: number
  armor: number
  helmet: boolean
  alive: boolean
}

/** Four stacked hit boxes per player, in height fractions of the hull. */
export function hitboxes(b: Pick<Body, 'pos' | 'ducked'>): { group: HitGroup; box: Box }[] {
  const h = b.ducked ? HULL_DUCK : HULL_STAND
  const s = h / HULL_STAND
  const [x, y, z] = b.pos
  const mk = (z0: number, z1: number, half: number): Box => [
    x - half,
    y - half,
    z + z0 * s,
    x + half,
    y + half,
    z + z1 * s,
  ]
  void EYE_STAND
  void EYE_DUCK
  return [
    { group: 'legs', box: mk(0, 28, HULL_HALF - 4) },
    { group: 'stomach', box: mk(28, 44, HULL_HALF - 3) },
    { group: 'chest', box: mk(44, 58, HULL_HALF - 2) },
    { group: 'head', box: mk(58, 72, 7) },
  ]
}

export interface ShotHit {
  kind: 'none' | 'world' | 'player'
  dist: number
  target?: number
  group?: HitGroup
}

export function traceShot(
  world: RayWorld,
  origin: Vec3,
  dir: Vec3,
  bodies: Body[],
  skipId: number,
  maxDist = 8192,
): ShotHit {
  const worldDist = world.raycast(origin, dir, maxDist)
  let best: ShotHit =
    worldDist === Number.POSITIVE_INFINITY
      ? { kind: 'none', dist: maxDist }
      : { kind: 'world', dist: worldDist }
  for (const b of bodies) {
    if (!b.alive || b.id === skipId) continue
    for (const hb of hitboxes(b)) {
      const t = rayBox(origin, dir, hb.box)
      if (t !== null && t < best.dist)
        best = { kind: 'player', dist: t, target: b.id, group: hb.group }
    }
  }
  return best
}

/** Range falloff with floor quantization, hit group, then armor (reference TakeDamage shape; floor placement VERIFIED by harness D-rows). Mutates armor; returns health damage. */
export function computeDamage(
  w: WeaponDef,
  group: HitGroup,
  dist: number,
  victim: Pick<Body, 'armor' | 'helmet'>,
  silenced = false,
): { health: number; armorLoss: number } {
  const base = silenced && w.silencer ? w.silencer.damage : w.damage
  const rangeMod = silenced && w.silencer ? w.silencer.rangeMod : w.rangeMod
  // VERIFIED (harness D-rows): the reference floors AFTER range scaling, BEFORE the hit-group multiplier
  let dmg = Math.floor(base * rangeMod ** (dist / 500)) * HIT_MULT[group]
  let armorLoss = 0
  const armored = victim.armor > 0 && (group !== 'head' || victim.helmet)
  if (armored) {
    const toHealth = dmg * w.armorRatio
    let loss = (dmg - toHealth) * 0.5
    let health = toHealth
    if (loss > victim.armor) {
      loss = victim.armor
      health = dmg - loss * 2
    }
    armorLoss = loss
    dmg = health
  }
  return { health: dmg, armorLoss }
}
