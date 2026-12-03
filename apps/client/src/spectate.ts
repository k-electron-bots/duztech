// Dead-player view: death cam, then chase cam on a living teammate until the round ends.
import type { PlayerSnap } from '@duztech/protocol'

/** INTERPRETATION: reference shows a brief death cam before observer mode ([R], length recalled, not measured). */
export const DEATH_CAM_SECONDS = 3

export type SpectateMode = 'deathcam' | 'chase'

export const spectateMode = (secondsSinceDeath: number): SpectateMode =>
  secondsSinceDeath < DEATH_CAM_SECONDS ? 'deathcam' : 'chase'

/** Living teammates in stable id order; `pick` cycles through them (fire input cycles). [R] default observer mode is chase. */
export function chaseTarget(
  players: PlayerSnap[],
  me: PlayerSnap,
  pick: number,
): PlayerSnap | undefined {
  const mates = players
    .filter((p) => p.alive && p.team === me.team && p.id !== me.id)
    .sort((a, b) => a.id - b.id)
  return mates.length ? mates[((pick % mates.length) + mates.length) % mates.length] : undefined
}
