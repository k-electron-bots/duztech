import type { PlayerBox, Vec3 } from '@duztech/sim'

// Rows 1.133/1.134, client slice: the same solid-player rule the server sim applies (spec 006),
// fed from the last snapshot so prediction stops at a blocking player. Positions are the snapshot's
// (not interpolated): the server steps against live positions, and the newest snapshot is the
// closest we hold. The snapshot carries `ducked` (FL_DUCKING), the server box uses the collision
// hull state (`ducking`); they differ for a few ticks around a duck, which the correction absorbs.
export function solidOthers(
  players:
    | readonly { id: number; alive: boolean; ducked: boolean; pos: Vec3 | number[] }[]
    | undefined,
  myId: number,
): PlayerBox[] {
  if (!players) return []
  const out: PlayerBox[] = []
  for (const p of players)
    if (p.alive && p.id !== myId) out.push({ id: p.id, pos: p.pos as Vec3, ducked: p.ducked })
  return out
}
