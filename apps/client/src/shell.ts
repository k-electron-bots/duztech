import * as THREE from 'three'

// Shell ejection and attacker hit confirmation (issue #53 slice 2). Presentation only, never feeds the sim.

/** [R] the server schedules brass eject per shot: AWP 0.55 s after the shot (end of the bolt cycle), the others at the shot. null = no brass. */
export function ejectDelayMs(weaponId: string): number | null {
  if (weaponId === 'knife') return null
  return weaponId === 'awp' ? 550 : 0
}

/** Half the casing's vertical extent (the mesh is 1.5 tall). Sim pos is the feet centre, so floor = feet z + this. */
export const SHELL_HALF_HEIGHT = 0.75
export function shellFloorZ(feetZ: number): number {
  return feetZ + SHELL_HALF_HEIGHT
}

export type V3 = [number, number, number]
export interface Shell {
  pos: V3
  vel: V3
  ageMs: number
}

/** [U] casing physics: gravity (units/s^2), floor bounce restitution, life and fade. */
const SHELL_GRAVITY = 800
const SHELL_RESTITUTION = 0.4
export const SHELL_LIFE_MS = 1500
const SHELL_FADE_MS = 400

/** Semi-implicit step; bounces on the floor plane z = floorZ. */
export function stepShell(s: Shell, dt: number, floorZ: number): Shell {
  const vel: V3 = [s.vel[0], s.vel[1], s.vel[2] - SHELL_GRAVITY * dt]
  const pos: V3 = [s.pos[0] + vel[0] * dt, s.pos[1] + vel[1] * dt, s.pos[2] + vel[2] * dt]
  if (pos[2] < floorZ) {
    pos[2] = floorZ
    vel[2] = -vel[2] * SHELL_RESTITUTION
    vel[0] *= 0.6
    vel[1] *= 0.6
  }
  return { pos, vel, ageMs: s.ageMs + dt * 1000 }
}

export function shellAlpha(ageMs: number): number {
  if (ageMs >= SHELL_LIFE_MS) return 0
  const fadeStart = SHELL_LIFE_MS - SHELL_FADE_MS
  return ageMs <= fadeStart ? 1 : (SHELL_LIFE_MS - ageMs) / SHELL_FADE_MS
}

export interface HitMarker {
  color: string
  ms: number
}

/** Attacker feedback on a damaging shot: white short for a body hit, red longer for a headshot, longest red for a kill. [U] look. */
export function hitMarkerFor(group: string, killed: boolean): HitMarker {
  if (killed) return { color: '#f33', ms: 400 }
  if (group === 'head') return { color: '#f33', ms: 250 }
  return { color: '#fff', ms: 120 }
}

export interface MarkerState {
  color: string
  until: number
  rank: number
}

/** Next marker state. A weaker hit (body) never cuts short a running stronger one (headshot, kill). */
export function markerAfter(
  cur: MarkerState | null,
  group: string,
  killed: boolean,
  nowMs: number,
): MarkerState {
  const hm = hitMarkerFor(group, killed)
  const rank = killed ? 2 : group === 'head' ? 1 : 0
  if (cur && cur.until > nowMs && cur.rank > rank) return cur
  return { color: hm.color, until: nowMs + hm.ms, rank }
}

export interface ShellRig {
  scene: THREE.Scene
  camera: THREE.Camera
  geo: THREE.BufferGeometry
}

export interface ShellView {
  m: THREE.Mesh
  s: Shell
  floor: number
}

/**
 * Eject a casing for one of MY shots: it spawns right-and-down of the camera, tossed up and right, after the
 * server-side eject delay (AWP waits out the bolt cycle). The bounce floor is the shooter's sim feet z plus
 * half the casing height, captured at the shot: a camera-derived offset drifts with duck and pitch (#58
 * review). Presentation only, never feeds the sim.
 */
export function ejectShell(
  rig: ShellRig,
  weaponId: string,
  feetZ: number,
  onShell: (v: ShellView) => void,
): void {
  const delay = ejectDelayMs(weaponId)
  if (delay === null) return
  setTimeout(() => {
    const { camera, scene, geo } = rig
    const dir = camera.getWorldDirection(new THREE.Vector3())
    const right = new THREE.Vector3().crossVectors(dir, camera.up).normalize()
    const up = camera.up
    const r = () => Math.random() - 0.5
    const p = camera.position
      .clone()
      .addScaledVector(right, 9)
      .addScaledVector(up, -6)
      .addScaledVector(dir, 14)
    const v = right
      .clone()
      .multiplyScalar(90 + r() * 40)
      .addScaledVector(up, 70 + r() * 30)
      .addScaledVector(dir, r() * 30)
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true }),
    )
    m.position.copy(p)
    scene.add(m)
    onShell({
      m,
      s: { pos: [p.x, p.y, p.z], vel: [v.x, v.y, v.z], ageMs: 0 },
      floor: shellFloorZ(feetZ),
    })
  }, delay)
}
