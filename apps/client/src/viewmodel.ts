import * as THREE from 'three'
import {
  type Part,
  type ViewKind,
  type ViewSource,
  viewKind,
  viewParts,
  viewState,
} from './viewmodel-spec'

/**
 * Placement tunables: the one place to change size, position and angle (issue #16, tagged
 * INTERPRETATION; to be replaced by values sourced from the reference game).
 */
export const PLACEMENT = {
  fov: 50,
  pos: [9, -6.5, -26] as [number, number, number],
  rot: [0.04, 0.32, 0.02] as [number, number, number],
  scale: 1,
}

/** The two renderer calls the viewmodel pass needs (a stub in tests). */
export interface PassRenderer {
  clearDepth(): void
  render(scene: THREE.Scene, camera: THREE.Camera): void
}

// Three.js side of the first-person viewmodel. Presentation only: it reads the local player's
// snapshot (weapon id, silenced) and draws boxes. It never feeds anything back into the sim.

const geoCache = new Map<string, THREE.BoxGeometry>()
const matCache = new Map<number, THREE.MeshLambertMaterial>()

function mesh(p: Part): THREE.Mesh {
  const key = p.size.join('x')
  let g = geoCache.get(key)
  if (!g) {
    g = new THREE.BoxGeometry(p.size[0], p.size[1], p.size[2])
    geoCache.set(key, g)
  }
  let m = matCache.get(p.color)
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color: p.color })
    matCache.set(p.color, m)
  }
  const o = new THREE.Mesh(g, m)
  o.position.set(p.pos[0], p.pos[1], p.pos[2])
  if (p.rotX) o.rotation.x = p.rotX
  return o
}

/**
 * Owns a scene and camera drawn after the world with the depth buffer cleared, so the gun never
 * clips into walls. Call `set` every frame with the held weapon and silencer state.
 */
export class ViewModel {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(PLACEMENT.fov, 1, 0.5, 200)
  private readonly root = new THREE.Group()
  private variants = new Map<string, THREE.Group>()
  private shown: THREE.Group | null = null
  visible = true
  /** Shape and silencer state currently shown (for tests and diagnostics). */
  kind: ViewKind | null = null
  silenced = false

  constructor() {
    // Gun space has the muzzle at -z, which is camera forward. Offset to the lower right.
    this.root.position.set(...PLACEMENT.pos)
    this.root.scale.setScalar(PLACEMENT.scale)
    this.root.rotation.set(...PLACEMENT.rot)
    this.scene.add(this.root)
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.4))
    const sun = new THREE.DirectionalLight(0xffffff, 1.2)
    sun.position.set(-3, 5, 4)
    this.scene.add(sun)
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
  }

  /** Swap to the shape for `weaponId` in the given silencer state (cached per shape+state). */
  set(weaponId: string, silenced: boolean): ViewKind {
    const kind = viewKind(weaponId)
    const key = `${kind}:${silenced ? 's' : 'n'}`
    let g = this.variants.get(key)
    if (!g) {
      g = new THREE.Group()
      for (const p of viewParts(weaponId, silenced)) g.add(mesh(p))
      g.visible = false
      this.root.add(g)
      this.variants.set(key, g)
    }
    if (this.shown !== g) {
      if (this.shown) this.shown.visible = false
      g.visible = true
      this.shown = g
    }
    this.kind = kind
    this.silenced = silenced
    return kind
  }

  /** Per-frame entry point: show the local player's held weapon, or hide when there is no one to show. */
  update(me: ViewSource | undefined): void {
    const st = viewState(me)
    this.visible = st.visible
    if (st.visible) this.set(st.weapon, st.silenced)
  }

  render(renderer: PassRenderer): void {
    if (!this.visible) return
    renderer.clearDepth()
    renderer.render(this.scene, this.camera)
  }
}
