// Crosshair gap from the sim's real shot cone. The reference crosshair is drawn by closed client code, so
// the pixel curve is [U] (issue #53): fixed-length 4-line cross, gap = cone angle x screen pixels per
// radian of vertical FOV, 4 px minimum. The cone itself (PlayerSnap.spread) is the sim's currentSpread:
// air / moving / ducked / standing and shot accuracy all come from there, never a client heuristic.

export const MIN_GAP_PX = 4

/** spread = half-width of the shot cone in unit-direction space (tan of the half-angle). */
export function crosshairGapPx(spread: number, screenHeightPx: number, vFovDeg: number): number {
  const rad = Number.isFinite(spread) ? Math.atan(Math.max(0, spread)) : 0
  const pxPerRad = screenHeightPx / ((vFovDeg * Math.PI) / 180)
  return Math.max(MIN_GAP_PX, rad * pxPerRad)
}

/** Drawn only for a living player who is not scoped (the scope overlay replaces it). */
export function crosshairVisible(me: { alive: boolean; scoped: number } | undefined): boolean {
  return !!me && me.alive && !me.scoped
}
