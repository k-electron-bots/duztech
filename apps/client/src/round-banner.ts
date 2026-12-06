import type { ServerMsg } from '@duztech/protocol'

type Snap = Extract<ServerMsg, { t: 'snap' }>

/** Round-end banner copy from the reference message set [R]. */
export const ROUND_BANNER = {
  T: 'Terrorists Win!',
  CT: 'Counter-Terrorists Win!',
  draw: 'Round Draw!',
} as const

export interface BannerState {
  visible: boolean
  text: string
}

/**
 * What the center-screen element shows this frame: the round-end banner while the
 * snap carries roundWinner (the dwell), otherwise the freeze countdown, otherwise
 * nothing. Row E12: banner appears on the first rendered frame that reads a snap
 * carrying roundWinner and clears on the first frame that reads the restart snap;
 * the dwell length itself is VERIFIED 5.0 s (row 1.102, #428) and pinned in
 * sim/test/round-flow.test.ts. The countdown estimates the sim clock from the last
 * snap and the wall clock since it arrived, ceiling to whole seconds.
 */
export function bannerState(
  snap: Snap,
  snapAt: number,
  now: number,
  playing: boolean,
): BannerState {
  if (!playing) return { visible: false, text: '' }
  const banner = snap.roundWinner && ROUND_BANNER[snap.roundWinner]
  if (banner) return { visible: true, text: banner }
  const estTick = snap.tick + ((now - snapAt) / 1000) * 100
  const left = (snap.freezeUntil - estTick) / 100
  if (left > 0) return { visible: true, text: `Round starts in ${Math.ceil(left)}` }
  return { visible: false, text: '' }
}

/**
 * True exactly on the snapshot that ends the dwell (winner set -> cleared). Row E12 /
 * the round-loop spec: the reference clears its decals at the round restart, so the
 * client wipes its impact decals on this transition only.
 */
export function roundRestarted(prev: Snap | null, next: Snap): boolean {
  return prev != null && prev.roundWinner != null && next.roundWinner == null
}
