// Input sampler: decouples raw key/button events from the sim tick. Events latch, so a tap
// shorter than a rendered frame (slow machine, hitching frame) still yields exactly one tick
// with the action held, while a held key stays held on every tick.

export interface SampledInput {
  forward: number
  side: number
  jump: boolean
  duck: boolean
  walk: boolean
  fire: boolean
  firePresses: number
  reload: boolean
  scope: boolean
  drop: boolean
  suicide: boolean
  flashlight: boolean
  slot: number
  lastinv: boolean
  autoSwitch: number
}

export class InputSampler {
  readonly held = new Set<string>()
  private latched = new Set<string>()
  private fireHeld = false
  private fireLatch = false
  private firePresses = 0
  private reloadLatch = false
  private scopeLatch = false
  private dropLatch = false
  private suicideLatch = false
  private flashlightLatch = false
  private slotLatch = 0
  private lastInvLatch = false
  private autoSwitch = 1

  keyDown(code: string): void {
    this.held.add(code)
    this.latched.add(code)
  }

  keyUp(code: string): void {
    this.held.delete(code)
  }

  setFire(down: boolean): void {
    if (down) {
      this.fireLatch = true
      this.firePresses = Math.min(255, this.firePresses + 1)
    }
    this.fireHeld = down
  }

  setReload(): void {
    this.reloadLatch = true
  }

  setFlashlight(): void {
    this.flashlightLatch = true
  }

  setDrop(): void {
    this.dropLatch = true
  }

  /** Console `kill` (row 1.163): no default key, reachable from the debug hook only. */
  setSuicide(): void {
    this.suicideLatch = true
  }

  setScope(): void {
    this.scopeLatch = true
  }

  setLastInv(): void {
    this.lastInvLatch = true
  }

  /** _cl_autowepswitch: rides on every sample (a userinfo value, not a command). */
  setAutoSwitch(v: number): void {
    this.autoSwitch = v
  }

  setSlot(n: number): void {
    this.slotLatch = n
  }

  /** Snapshot the current input and consume the latches. Call once per sim tick. */
  sample(): SampledInput {
    const h = (c: string) => this.held.has(c) || this.latched.has(c)
    const out: SampledInput = {
      forward: (h('KeyW') ? 1 : 0) - (h('KeyS') ? 1 : 0),
      side: (h('KeyD') ? 1 : 0) - (h('KeyA') ? 1 : 0),
      jump: h('Space'),
      duck: h('ControlLeft') || h('KeyC'),
      walk: h('ShiftLeft'),
      fire: this.fireHeld || this.fireLatch,
      firePresses: this.firePresses,
      reload: this.reloadLatch,
      scope: this.scopeLatch,
      drop: this.dropLatch,
      suicide: this.suicideLatch,
      flashlight: this.flashlightLatch,
      slot: this.slotLatch,
      lastinv: this.lastInvLatch,
      autoSwitch: this.autoSwitch,
    }
    this.resetLatches()
    return out
  }

  /**
   * Consume the fire latches without effect (row E2, judge ruling 2026-12-04): while the player is
   * dead the reference's dead-view path eats IN_ATTACK (observer.cpp HandleButtons cycles spectator
   * targets), and on respawn only currently-held buttons count - an already-released click is gone
   * [R]. The apply-forward snapshot would otherwise carry such a latch to the first post-respawn
   * tick. fireHeld is NOT touched: held auto fire resumes on respawn, as in the reference.
   */
  consumeFire(): void {
    this.fireLatch = false
    this.firePresses = 0
  }

  private resetLatches(): void {
    this.latched.clear()
    this.fireLatch = false
    this.firePresses = 0
    this.reloadLatch = false
    this.scopeLatch = false
    this.dropLatch = false
    this.suicideLatch = false
    this.flashlightLatch = false
    this.slotLatch = 0
    this.lastInvLatch = false
  }

  /**
   * Frame-boundary snapshot for apply-forward sampling (row E2, judge ruling 2026-12-04): the
   * ticks of the window that just elapsed consume the input state latched at the window's START,
   * matching the reference's frame-quantized sampling, instead of the state at the frame callback
   * applied backward. main.ts keeps a dedicated `dst` sampler, captures into it once per rendered
   * frame, and has the sim ticks sample from it. Held state is replaced; edge latches MOVE into
   * `dst` and accumulate there until a tick consumes them, so a frame that runs no tick (sub-10 ms
   * frame) does not drop a tap. Edge timing therefore shifts one window forward vs the old loop,
   * the same shift the held keys get.
   */
  captureFrame(dst: InputSampler): void {
    dst.held.clear()
    for (const c of this.held) dst.held.add(c)
    dst.fireHeld = this.fireHeld
    dst.autoSwitch = this.autoSwitch
    for (const c of this.latched) dst.latched.add(c)
    dst.fireLatch = dst.fireLatch || this.fireLatch
    dst.firePresses = Math.min(255, dst.firePresses + this.firePresses)
    dst.reloadLatch = dst.reloadLatch || this.reloadLatch
    dst.scopeLatch = dst.scopeLatch || this.scopeLatch
    dst.dropLatch = dst.dropLatch || this.dropLatch
    dst.suicideLatch = dst.suicideLatch || this.suicideLatch
    dst.flashlightLatch = dst.flashlightLatch || this.flashlightLatch
    dst.slotLatch = dst.slotLatch || this.slotLatch
    dst.lastInvLatch = dst.lastInvLatch || this.lastInvLatch
    this.resetLatches()
  }
}
