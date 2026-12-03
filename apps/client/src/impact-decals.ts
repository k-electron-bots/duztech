// Impact decals (issue #53 slice 6): a small bullet-hole decal plus a short dust puff where a
// bullet STOPS in the world (shot event worldHits; penetrated walls along the way get none).
// Presentation only, never feeds the sim.
//
// The reference decal/puff art lives in the closed client, so the look is [U] throughout: a small
// dark quad floated just off the surface along the reverse ray, a gray puff sprite that fades
// over PUFF_MS, and a FIFO cap so an arena cannot accumulate decals without bound. The quad
// ignores impact obliquity (no stretch or angle by incidence): [U], unmeasured nit. Decals and
// puffs clear on round restart, as the reference clears its decals.

export interface WorldImpact {
  at: [number, number, number]
  dir: [number, number, number]
}

export interface Decal extends WorldImpact {
  bornMs: number
}

export interface Puff {
  at: [number, number, number]
  bornMs: number
}

/** [U] cap on live decals; the oldest drop off first. */
export const DECAL_CAP = 64
/** [U] distance the decal floats off the surface against z-fighting. */
export const DECAL_OFFSET = 0.15
/** [U] puff fade duration. */
export const PUFF_MS = 250

/** Render position for a decal: the impact point backed off along the reverse ray. */
export function decalPosition(d: WorldImpact): [number, number, number] {
  return [
    d.at[0] - d.dir[0] * DECAL_OFFSET,
    d.at[1] - d.dir[1] * DECAL_OFFSET,
    d.at[2] - d.dir[2] * DECAL_OFFSET,
  ]
}

/** Puff opacity `sinceMs` into its run: a linear fade from 1 to 0 over PUFF_MS. */
export function puffAlpha(sinceMs: number): number {
  if (sinceMs <= 0) return 1
  if (sinceMs >= PUFF_MS) return 0
  return 1 - sinceMs / PUFF_MS
}

export class ImpactDecals {
  readonly decals: Decal[] = []
  readonly puffs: Puff[] = []

  /** One decal + puff per world impact from a shot event. */
  spawn(impacts: WorldImpact[], nowMs: number): void {
    for (const h of impacts) {
      this.decals.push({ ...h, bornMs: nowMs })
      this.puffs.push({ at: decalPosition(h), bornMs: nowMs }) // floated off the surface too
    }
    if (this.decals.length > DECAL_CAP) this.decals.splice(0, this.decals.length - DECAL_CAP)
  }

  /** Round restart: the reference clears its decals, so the replica does too. */
  clear(): void {
    this.decals.length = 0
    this.puffs.length = 0
  }

  /** Drops puffs whose fade has finished. Decals persist (until the FIFO cap drops them). */
  prune(nowMs: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--)
      if (nowMs - this.puffs[i].bornMs >= PUFF_MS) this.puffs.splice(i, 1)
  }
}
