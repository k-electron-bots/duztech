/** Seeded fuzz agent: random inputs held for a few decisions, to reach rare states the learned policies never visit. */
import { type Action, type Policy, emptyAction } from './client'
import { MAX_TURN_DEG, rng } from './policy'

export function fuzzPolicy(seed: number): Policy {
  const r = rng(seed)
  let hold = 0
  let a: Action = emptyAction()
  return () => {
    if (hold-- <= 0) {
      hold = 1 + Math.floor(r() * 12)
      a = emptyAction()
      a.forward = r() < 0.6 ? 1 : r() < 0.5 ? -1 : 0
      a.side = r() < 0.3 ? (r() < 0.5 ? -1 : 1) : 0
      a.dyaw = (r() * 2 - 1) * MAX_TURN_DEG
      a.dpitch = (r() * 2 - 1) * 10
      a.fire = r() < 0.4
      a.jump = r() < 0.15
      a.duck = r() < 0.15
      a.reload = r() < 0.08
      a.scope = r() < 0.1
      a.slot = r() < 0.2 ? (([2, 3] as const)[Math.floor(r() * 2)] ?? 0) : 0
    }
    return { ...a, jump: a.jump && hold === 0 ? true : a.jump }
  }
}
