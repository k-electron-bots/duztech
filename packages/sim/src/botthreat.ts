/** Fraction of the current threat's range a rival must be under to count as significantly closer (cs_bot.h:1376). [R] */
export const SIGNIFICANT_RANGE_FRACTION = 0.7

/**
 * CCSBot::IsSignificantlyCloser (cs_bot.h:1376): the test player is under 0.7 of the reference range. Strict. A missing
 * reference counts as closer. Ranges are origin to origin. [R]
 */
export function significantlyCloser(testRange: number, referenceRange: number | null): boolean {
  if (referenceRange === null) return true
  return testRange < referenceRange * SIGNIFICANT_RANGE_FRACTION
}

/**
 * Threat stickiness in FindMostDangerousThreat (cs_bot_vision.cpp:988-1006, REGAMEDLL_ADD): the bot keeps its current threat
 * while it is still among the visible threats and no other visible threat is significantly closer than it. Returns whether
 * to keep the current threat. `currentRange` is null when the current threat is not visible. [R]
 */
export function keepCurrentThreat(
  currentRange: number | null,
  otherRanges: readonly number[],
): boolean {
  if (currentRange === null) return false
  return !otherRanges.some((r) => significantlyCloser(r, currentRange))
}

/** Close-combat range of the sniper preference, compared against the SQUARED distance as the source does (cs_bot_vision.cpp:1013). [R] */
export const CLOSE_COMBAT_RANGE = 500

/** One visible threat, in player index order. `distSq` is the squared origin distance (CloseInfo.range in the source). */
export interface ThreatInfo {
  id: number
  distSq: number
  sniper: boolean
  lookingAtMe: boolean
}

/**
 * CBot::IsPlayerLookingAtMe (bot.h:412-425): the other's forward (view yaw plus punch yaw, degrees) dotted in x,y with the
 * 3D-normalised offset from the bot to the other is under -0.9, and the bot sees the other's eye. `dx`, `dy`, `dz` are other
 * minus bot. `otherPitch` is view pitch plus punch pitch. [R]
 */
export function lookingAtMe(
  otherYaw: number,
  dx: number,
  dy: number,
  dz: number,
  eyeVisible: boolean,
  otherPitch = 0,
): boolean {
  const len = Math.hypot(dx, dy, dz)
  if (len === 0 || !eyeVisible) return false
  const a = (otherYaw * Math.PI) / 180
  // The forward vector has x,y length cos(pitch) (view pitch plus punch pitch, degrees), so the xy dot scales by it.
  const cp = Math.cos((otherPitch * Math.PI) / 180)
  return (cp * (Math.cos(a) * dx + Math.sin(a) * dy)) / len < -0.9
}

/**
 * Sniper preference (cs_bot_vision.cpp:787-844 and :1008-1024, REGAMEDLL_ADD): when the bot carries a sniper rifle and sees an
 * enemy with a sniper rifle out, it attacks the sniper threat unless a threat in close combat (squared distance under 500) is
 * looking at it. The sniper threat is the closest one looking at the bot, else the closest. Returns the chosen id, or null for
 * no preference (the closest-threat rule then applies). `threats` is in player index order. [R]
 */
export function pickSniperThreat(
  botIsSniper: boolean,
  threats: readonly ThreatInfo[],
): number | null {
  let sniper: ThreatInfo | null = null
  let facing = false
  for (const th of threats) {
    if (!th.sniper) continue
    if (!sniper) {
      sniper = th
      facing = th.lookingAtMe
    } else if (th.lookingAtMe) {
      if (!facing || th.distSq < sniper.distSq) {
        sniper = th
        facing = true
      }
    } else if (!facing && th.distSq < sniper.distSq) sniper = th
  }
  if (!botIsSniper || !sniper) return null
  const byRange = [...threats].sort((a, b) => a.distSq - b.distSq)
  for (const th of byRange) if (th.distSq < CLOSE_COMBAT_RANGE && th.lookingAtMe) return th.id
  return sniper.id
}
