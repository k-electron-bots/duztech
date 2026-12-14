import * as THREE from 'three'
import { flashFor, kickDurationMs, kickOffset, MUZZLE_FLASH_MS } from './shot-fx'
import { viewmodelBob } from './viewbob'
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

// [U] Recovery bound for an undrawn first-person flash after a slow frame, not its normal lifetime.
const UNSEEN_FLASH_MAX_MS = 200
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
  private readonly flash = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  )
  private shotFlash: { at: number; weapon: string; drawn: boolean } | undefined
  private weaponId = ''
  private kickStart = -1
  private kickMs = 0

  /** Muzzle position per shape+silencer variant, computed once when the variant is built. */
  private readonly muzzles = new Map<string, [number, number, number]>()

  private static muzzleOf(weaponId: string, silenced: boolean): [number, number, number] {
    let best: [number, number, number] = [0, 0, -40]
    let front = 0
    for (const p of viewParts(weaponId, silenced)) {
      const z = p.pos[2] - p.size[2] / 2
      if (z < front) {
        front = z
        best = [p.pos[0], p.pos[1], z]
      }
    }
    return best
  }

  get flashVisible(): boolean {
    return this.flash.visible
  }

  /** A shot left the barrel: start the kick and the muzzle flash. Called for real shots only, never dry fire. */
  fire(weaponId: string, silenced: boolean, nowMs: number): void {
    this.kickStart = nowMs
    this.kickMs = kickDurationMs(weaponId)
    const f = flashFor(weaponId, silenced)
    this.shotFlash = undefined
    if (f) {
      const m =
        this.muzzles.get(`${viewKind(weaponId)}:${silenced ? 's' : 'n'}`) ??
        ViewModel.muzzleOf(weaponId, silenced)
      this.flash.position.set(m[0], m[1], m[2] - 1)
      this.flash.scale.setScalar(f.size)
      this.flash.rotation.z = Math.random() * Math.PI
      this.shotFlash = { at: nowMs, weapon: weaponId, drawn: false }
    }
  }

  /** Per-frame: apply the kick offset, timed motion (draw/reload/bolt, slice 5) and the view bob (row 1.59); hide the flash when its time is up. */
  animate(
    nowMs: number,
    bob = 0,
    motion: { dip: number; roll: number } = { dip: 0, roll: 0 },
  ): void {
    const k = kickOffset(nowMs - this.kickStart, this.kickMs)
    const vb = viewmodelBob(bob)
    this.root.position.set(
      PLACEMENT.pos[0] + vb.offset[0],
      PLACEMENT.pos[1] + k.up + motion.dip + vb.offset[1],
      PLACEMENT.pos[2] + k.back + vb.offset[2],
    )
    this.root.rotation.set(
      PLACEMENT.rot[0] + vb.angles[0],
      PLACEMENT.rot[1] + vb.angles[1],
      PLACEMENT.rot[2] + motion.roll + vb.angles[2],
    )
    const f = this.shotFlash
    const age = f ? nowMs - f.at : Infinity
    this.flash.visible =
      this.visible &&
      f?.weapon === this.weaponId &&
      age >= 0 &&
      (age < MUZZLE_FLASH_MS || (!f.drawn && age < UNSEEN_FLASH_MAX_MS))
  }

  constructor() {
    // Gun space has the muzzle at -z, which is camera forward. Offset to the lower right.
    this.root.position.set(...PLACEMENT.pos)
    this.root.scale.setScalar(PLACEMENT.scale)
    this.root.rotation.set(...PLACEMENT.rot)
    this.scene.add(this.root)
    this.flash.visible = false
    this.root.add(this.flash)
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
      this.muzzles.set(key, ViewModel.muzzleOf(weaponId, silenced))
    }
    if (this.shown !== g) {
      if (this.shown) this.shown.visible = false
      g.visible = true
      this.shown = g
    }
    this.weaponId = weaponId
    this.kind = kind
    this.silenced = silenced
    return kind
  }

  /** Per-frame entry point: show the local player's held weapon, or hide when there is no one to show. */
  update(me: ViewSource | undefined): void {
    const st = viewState(me)
    this.visible = st.visible
    if (!st.visible || st.silenced || this.shotFlash?.weapon !== st.weapon) {
      this.shotFlash = undefined
      this.flash.visible = false
    }
    if (st.visible) this.set(st.weapon, st.silenced)
  }

  render(renderer: PassRenderer): void {
    if (!this.visible) return
    renderer.clearDepth()
    renderer.render(this.scene, this.camera)
    if (this.flash.visible && this.shotFlash) this.shotFlash.drawn = true
  }
}
