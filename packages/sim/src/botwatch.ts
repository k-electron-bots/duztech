// Stub for the red state (spec 010 B1): compiles, returns wrong values.
export interface Watch {
  seen: Map<number, { tick: number; isEnemy: boolean }>
}
export const newWatch = (): Watch => ({ seen: new Map() })
export function noteSeen(_w: Watch, _id: number, _isEnemy: boolean, _tick: number): void {}
export function watchCounts(_w: Watch, _tick: number): { enemies: number; friends: number } {
  return { enemies: -1, friends: -1 }
}
export const isOutnumbered = (_c: { enemies: number; friends: number }): boolean => false
export const outnumberedCount = (_c: { enemies: number; friends: number }): number => -1
