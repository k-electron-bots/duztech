import { type InterpPlayer, type InterpSnap, sampleAt } from './interp'

/** Sample only the current remote life, starting with the snapshot carrying its spawn event. */
export function sampleRemoteAt<P extends InterpPlayer>(
  snaps: (InterpSnap<P> & { events: readonly { t: string; id?: number }[] })[],
  id: number,
  renderTick: number,
): ReturnType<typeof sampleAt<P>> {
  for (let i = snaps.length - 1; i > 0; i--) {
    if (snaps[i]?.events.some((event) => event.t === 'spawn' && event.id === id))
      return sampleAt(snaps, id, renderTick, i)
  }
  return sampleAt(snaps, id, renderTick)
}
