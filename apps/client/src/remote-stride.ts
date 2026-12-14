import { interpTeleport } from './interp'

interface StridePose {
  alive: boolean
  grounded: boolean
  wet: boolean
}

const CYCLE_UNITS = 110
const SWING_RAD = 0.55
const STILL_EPSILON = 1e-4

/** Cosmetic only: sample the drawn XY path, never change or predict that path. */
export class RemoteStride {
  private previous: [number, number, number] | undefined
  private distance = 0

  reset(): void {
    this.previous = undefined
    this.distance = 0
  }

  sample(pos: [number, number, number], pose: StridePose): [number, number] {
    if (!pose.alive || !pose.grounded || pose.wet) {
      this.reset()
      return [0, 0]
    }
    const prev = this.previous
    this.previous = [...pos]
    if (!prev || interpTeleport(prev, pos)) {
      this.distance = 0
      return [0, 0]
    }
    const moved = Math.hypot(pos[0] - prev[0], pos[1] - prev[1])
    if (moved <= STILL_EPSILON) {
      this.distance = 0
      return [0, 0]
    }
    this.distance = (this.distance + moved) % CYCLE_UNITS
    const angle = Math.sin((this.distance / CYCLE_UNITS) * Math.PI * 2) * SWING_RAD
    return [angle, -angle]
  }
}
