export type Vec3 = [number, number, number]
export const v3 = (x = 0, y = 0, z = 0): Vec3 => [x, y, z]
export const hlen2 = (v: Vec3) => Math.hypot(v[0], v[1])
/** View angles in degrees: yaw about +Z (0 = +X), pitch positive looks down. */
export function forwardOf(yaw: number, pitch: number): Vec3 {
  const y = (yaw * Math.PI) / 180
  const p = (pitch * Math.PI) / 180
  return [Math.cos(y) * Math.cos(p), Math.sin(y) * Math.cos(p), -Math.sin(p)]
}
export function rightOf(yaw: number): Vec3 {
  const y = (yaw * Math.PI) / 180
  return [Math.sin(y), -Math.cos(y), 0]
}
export function upOf(yaw: number, pitch: number): Vec3 {
  const f = forwardOf(yaw, pitch)
  const r = rightOf(yaw)
  return [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
}
export function norm(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
