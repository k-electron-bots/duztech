// Stub for the red state (spec 009 S1): compiles, returns wrong values.
export const EXTRAPOLATE_TICKS = 0
export interface InterpPlayer {
  id: number
  pos: number[]
  yaw: number
}
export interface InterpSnap<P extends InterpPlayer> {
  tick: number
  players: P[]
}
export function sampleAt<P extends InterpPlayer>(
  _snaps: InterpSnap<P>[],
  _id: number,
  _renderTick: number,
): { pos: number[]; yaw: number; s: P } | null {
  return null
}
export class TickClock {
  onSnap(_tick: number, _localMs: number): void {}
  tickAt(_localMs: number): number {
    return 0
  }
  reset(): void {}
}
export function viewTickAt(_clock: TickClock, _nowMs: number, _interpMs: number): number {
  return -1
}
