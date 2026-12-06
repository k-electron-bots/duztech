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
