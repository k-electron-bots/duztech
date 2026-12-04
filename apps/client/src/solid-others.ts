import {
  type Bsp,
  type PlayerBox,
  type PlayerMove,
  type UserCmd,
  type Vec3,
  stepPlayer,
} from '@duztech/sim'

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
    if (p.alive && p.id !== myId)
      out.push({
        id: p.id,
        pos: [p.pos[0] as number, p.pos[1] as number, p.pos[2] as number],
        ducked: p.ducked,
      })
  return out
}

/**
 * The one prediction step both client paths call (per-frame and reconcile replay), so the others
 * list cannot be dropped from one of them: stepPlayer with the other living players as solid boxes.
 */
export function predictStep(
  bsp: Bsp,
  m: PlayerMove,
  cmd: UserCmd,
  maxSpeed: number,
  players: Parameters<typeof solidOthers>[0],
  myId: number,
): void {
  stepPlayer(bsp, m, cmd, maxSpeed, undefined, solidOthers(players, myId))
}
