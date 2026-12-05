// Row 1.59 (published SDK cl_dll/view.cpp V_CalcBob): client-side view bob, render-only. Never
// feeds the sim: aim, hitscan and collision read the un-bobbed state. cl_bob 0.01 is the SDK
// default, ruled by the judge 12-05 (view.cpp:1720-1722); the 0.002 in an older table was unsourced and is rejected (issue #62).

/** cl_bobcycle: seconds per full bob cycle (SDK default). */
export const CL_BOBCYCLE = 0.8
/** cl_bobup: fraction of the cycle in the rising piece (SDK default). */
export const CL_BOBUP = 0.5
/** cl_bob: amplitude scale on horizontal speed. SDK default, ruled by the judge 12-05. */
export const CL_BOB = 0.01

export interface BobState {
  /** Ground time in seconds; airborne frames do not advance it. */
  bobtime: number
  /** Last computed bob; airborne frames return it unchanged. */
  bob: number
}

export const newBobState = (): BobState => ({ bobtime: 0, bob: 0 })

/**
 * One rendered frame of the bob. dtS is the frame time in seconds, speed2d the horizontal speed,
 * onGround from the predicted player. Returns the camera-height offset for this frame.
 */
export function viewBob(s: BobState, dtS: number, speed2d: number, onGround: boolean): number {
  if (!onGround) return s.bob
  s.bobtime += dtS
  let cycle = (s.bobtime % CL_BOBCYCLE) / CL_BOBCYCLE
  cycle =
    cycle < CL_BOBUP
      ? (Math.PI * cycle) / CL_BOBUP
      : Math.PI + (Math.PI * (cycle - CL_BOBUP)) / (1 - CL_BOBUP)
  let bob = speed2d * CL_BOB
  bob = bob * 0.3 + bob * 0.7 * Math.sin(cycle)
  s.bob = Math.max(-7, Math.min(4, bob))
  return s.bob
}

export interface ViewmodelBob {
  /** Camera-space origin offset: [right, up, back] (three.js: +x right, +y up, +z toward the viewer). */
  offset: [number, number, number]
  /** Angle deltas in radians: [pitch (x), yaw (y), roll (z)]. */
  angles: [number, number, number]
}

/**
 * SDK view.cpp V_CalcRefdef viewmodel block (lines 651-660): origin += bob x 0.4 x forward on all
 * three axes, origin.z += bob, then YAW -= bob x 0.5, ROLL -= bob x 1, PITCH -= bob x 0.3 (degrees).
 * The viewmodel pass is camera-space, so the view forward is -z; the axis and rotation mapping is
 * an interpretation (the reference viewmodel is world-space).
 */
export function viewmodelBob(bob: number): ViewmodelBob {
  const deg = (d: number) => (d * Math.PI) / 180
  return {
    offset: [0, bob, -bob * 0.4],
    angles: [deg(-bob * 0.3), deg(-bob * 0.5), deg(-bob * 1.0)],
  }
}
