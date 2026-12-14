import { type InterpPlayer, type InterpSnap, sampleAt } from './interp'

interface RemoteMotion {
  onGround?: boolean
  vel?: readonly number[]
}

// Grounded steps and landings can change sampled Z without lasting vertical motion.
// In air the original slope avoids increasing overshoot when the next landing is unknown.
const groundedVz = (player: RemoteMotion) => (player.onGround ? player.vel?.[2] : undefined)

/** Sample only the current remote life, starting with the snapshot carrying its spawn event. */
export function sampleRemoteAt<P extends InterpPlayer & RemoteMotion>(
  snaps: (InterpSnap<P> & { events: readonly { t: string; id?: number }[] })[],
  id: number,
  renderTick: number,
): ReturnType<typeof sampleAt<P>> {
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i]?.events.some((event) => event.t === 'spawn' && event.id === id))
      return sampleAt(snaps, id, renderTick, i, groundedVz)
  }
  return sampleAt(snaps, id, renderTick, 0, groundedVz)
}
