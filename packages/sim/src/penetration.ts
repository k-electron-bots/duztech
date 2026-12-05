/**
 * Wall penetration (slice 2f, issue #5). Port of the reference FireBullets3 world-penetration shape.
 *
 * VERIFIED (harness 20261203, issue #5 comment 7376842580): pen counts AWP 3 / M4A1 2 / USP 1 / glock 1,
 * the per-segment int-truncated damage chain, dmgMod 0.5 on the two measured arena surfaces, and the
 * ~8u entry jump on a concrete-type shell for the 5.56mm round.
 * [R] (reference source, issue #5 comment 7376938972, not harness-measured): the full material table.
 * [R] (recalled, not on the issue): per-ammo penetration power and distance, and wood power decay.
 */

export type Material =
  | 'concrete'
  | 'wood'
  | 'metal'
  | 'grate'
  | 'vent'
  | 'computer'
  | 'tile'
  | 'dirt'

export interface MaterialDef {
  /** Damage multiplier applied once per surface transition (int-truncated). */
  dmgMod: number
  /** Multiplier on the ammo's penetration power; the result is the forward jump charged to the budget. */
  powerDecay: number
}

export const MATERIALS: Record<Material, MaterialDef> = {
  concrete: { dmgMod: 0.5, powerDecay: 0.25 }, // default; dmgMod 0.5 VERIFIED on both measured arena walls
  // Source (cbase.cpp FireBullets3 material switch): wood has no power case, so iPenetrationPower stays unscaled (decay 1.0)
  // and only the damage factor 0.6 applies. No arena surface classifies as wood, so it is unreachable in-game.
  wood: { dmgMod: 0.6, powerDecay: 1.0 },
  metal: { dmgMod: 0.2, powerDecay: 0.15 }, // [R]
  grate: { dmgMod: 0.4, powerDecay: 0.5 }, // [R]
  vent: { dmgMod: 0.45, powerDecay: 0.5 }, // [R]
  computer: { dmgMod: 0.45, powerDecay: 0.4 }, // [R]
  tile: { dmgMod: 0.3, powerDecay: 0.65 }, // [R]
  // Rig-VERIFIED 20261203 (issue #68): out_snbag2 hits the reference default branch — dmgMod 0.5
  // and no power decay; the measured entry jump cleared a 16u wall in one hop (full ammo power).
  dirt: { dmgMod: 0.5, powerDecay: 1.0 },
}

export const DEFAULT_MATERIAL: Material = 'concrete'

/** Texture (without the animated `-N`/`+N` prefix) to material. Arena textures fall to the concrete default except the sandbag emplacement: out_snbag2 is dirt-class (rig, issue #68). */
export const TEXTURE_MATERIALS: Record<string, Material> = { out_snbag2: 'dirt' } // keys lower-case

export function materialOfTexture(name: string): Material {
  // PM_TraceTexture (pm_shared.cpp:360-368): drop a leading -N/+N pair, then one of { ! ~ space.
  let bare = name
  if (bare[0] === '-' || bare[0] === '+') bare = bare.slice(2)
  if (bare[0] === '{' || bare[0] === '!' || bare[0] === '~' || bare[0] === ' ') bare = bare.slice(1)
  // PM_FindTextureType (pm_shared.cpp:136-166): exact case-insensitive match, else concrete.
  return TEXTURE_MATERIALS[bare.toLowerCase()] ?? DEFAULT_MATERIAL
}

/** [R] FireBullets3 ammo penetration power and distance budget (recalled, not harness-measured). */
// The CBaseEntity::FireBullets3 ammo switch (source cbase.cpp): power / penetration distance.
// Buckshot defaults to 0/0 (no penetration), matching the source default branch.
export const AMMO: Record<string, { power: number; distance: number }> = {
  '556mm': { power: 35, distance: 4000 },
  '338mag': { power: 45, distance: 8000 },
  '9mm': { power: 21, distance: 800 },
  '45acp': { power: 15, distance: 500 },
  '762mm': { power: 39, distance: 5000 },
  '50ae': { power: 30, distance: 1000 },
  '57mm': { power: 30, distance: 2000 },
  '357sig': { power: 25, distance: 800 },
  buckshot: { power: 0, distance: 0 },
}

/** Forward jump past a surface: int(ammo power x material decay). 556mm on concrete = int(8.75) = 8, matching the measured ~8u entry jump. */
export function penetrationJump(power: number, material: Material): number {
  return Math.floor(power * MATERIALS[material].powerDecay)
}

export interface PenWall {
  /** Distance travelled in this segment, from the segment start to the wall entry. */
  dist: number
  dmgMod: number
  /** Cumulative distance from the shot origin to just past this wall's exit jump: the falloff
   *  origin for everything the bullet hits afterwards (row 1.119 chains). */
  exitDist: number
}

export interface ShotPath {
  /** Walls the bullet passed through, in order. */
  walls: PenWall[]
  /** Distance of the last segment, from the last exit to the target. */
  finalDist: number
}

/** Per-segment int truncation: travel loss, then dmgMod at each wall, then the last segment. Returns every stage after the base. */
export function penetrationChain(base: number, rangeMod: number, path: ShotPath): number[] {
  const out: number[] = []
  let dmg = base
  for (const w of path.walls) {
    dmg = Math.floor(dmg * rangeMod ** (w.dist / 500))
    out.push(dmg)
    dmg = Math.floor(dmg * w.dmgMod)
    out.push(dmg)
  }
  dmg = Math.floor(dmg * rangeMod ** (path.finalDist / 500))
  out.push(dmg)
  return out
}

/**
 * [R] Player-body pass cost: damage x 0.75 per player the bullet passes through (row 1.119).
 * Shape VERIFIED by the 1.106 underwater double-hit: floor(seg1) 31 -> x0.75 -> floor(seg2
 * falloff) 22. Each pass also consumes one penetration count, like a wall surface, and charges
 * no distance budget (flesh has no power jump). [R] source-read, not rig-measured: count cost,
 * no budget charge.
 */
export const PLAYER_PASS_MULT = 0.75

export interface PenSpec {
  /** Surface transitions the bullet may start: a wall passes only while count > 1 (pen 1 stops at the first wall). */
  count: number
  power: number
  distance: number
}
