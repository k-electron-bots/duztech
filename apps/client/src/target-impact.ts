import * as THREE from 'three'

// [U] Stylized spatter at the rendered region, not reconstructed bullet contact.
const DURATION = 200
// Irregular, unequal flecks. Coordinates and radii are in texture pixels.
const FLECKS = [
  [29, 29, 5.5, 3.8, 0.7],
  [22, 34, 4.1, 2.5, -0.8],
  [38, 32, 4.3, 1.9, 0.3],
  [33, 23, 3.1, 2.0, -0.6],
  [17, 26, 3.1, 1.7, -0.5],
  [46, 40, 2.7, 1.8, 0.9],
  [24, 18, 2.4, 1.4, 0.4],
  [30, 44, 2.7, 1.3, 1.2],
  [52, 34, 2.1, 1.2, 0.5],
] as const

export class TargetImpact {
  private readonly ray = new THREE.Raycaster()
  private readonly center = new THREE.Vector3()
  private readonly direction = new THREE.Vector3()
  private readonly sprite: THREE.Sprite
  private hit: { target: number; group: string; at: number } | undefined

  constructor(scene: THREE.Scene) {
    const n = 64
    const data = new Uint8Array(n * n * 4)
    for (const [cx, cy, rx, ry, angle] of FLECKS) {
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const dx = x - cx
          const dy = y - cy
          const d = Math.hypot((dx * c + dy * s) / rx, (dy * c - dx * s) / ry)
          if (d >= 1) continue
          const i = (y * n + x) * 4
          const fill = 1 - d
          const alpha = Math.round(237 * Math.min(1, fill * 4))
          if (alpha <= data[i + 3]) continue
          data[i] = Math.round(71 + 27 * fill)
          data[i + 1] = Math.round(111 + 43 * fill)
          data[i + 2] = Math.round(39 + 10 * fill)
          data[i + 3] = alpha
        }
      }
    }
    const tex = new THREE.DataTexture(data, n, n)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false }),
    )
    this.sprite.visible = false
    scene.add(this.sprite)
  }

  reset(): void {
    this.hit = undefined
    this.sprite.visible = false
  }

  onHit(target: number, group: string, at: number): void {
    this.hit = { target, group, at }
  }

  clear(target: number): void {
    if (this.hit?.target === target) this.hit = undefined
  }

  update(
    now: number,
    camera: THREE.Camera,
    targetOf: (id: number, group: string) => { mesh: THREE.Mesh; localZ?: number } | undefined,
    clearLine: (from: THREE.Vector3, to: THREE.Vector3) => boolean,
  ): void {
    this.sprite.visible = false
    if (!this.hit) return
    const age = now - this.hit.at
    if (age >= DURATION) {
      this.hit = undefined
      return
    }
    const part = targetOf(this.hit.target, this.hit.group)
    if (!part) return
    const { mesh } = part
    mesh.updateWorldMatrix(true, false)
    this.center.set(0, 0, part.localZ ?? 0).applyMatrix4(mesh.matrixWorld)
    this.direction.copy(this.center).sub(camera.position).normalize()
    this.ray.set(camera.position, this.direction)
    const surface = this.ray.intersectObject(mesh, false)[0]?.point
    if (!surface) return
    this.sprite.position.copy(surface).addScaledVector(this.direction, -0.35)
    if (!clearLine(camera.position, this.sprite.position)) return
    const progress = Math.max(0, age / DURATION)
    this.sprite.scale.setScalar(23 + 8 * progress)
    this.sprite.material.opacity = 0.95 * (1 - progress ** 2)
    this.sprite.visible = true
  }
}
