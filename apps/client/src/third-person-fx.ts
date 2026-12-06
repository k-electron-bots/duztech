// Third-person shot feedback (issue #53 slice 4): muzzle flash and brass for OTHER players' shots,
// driven by the server 'shot' event plus the shooter's snapshot weapon/pos/yaw. Presentation only,
// never feeds the sim. Own-shot feedback lives in fire-feedback.ts / shell.ts.
//
// [R] flash intensities (shot-fx flashFor) and the brass schedule (shell ejectDelayMs: AWP 0.55 s
// after the shot, others at the shot, knife none) are the same seams as the own-shot feedback.
// [U] muzzle attach point, toss velocities and flash look: the reference client is closed.

import { ejectDelayMs, type Shell, shellAlpha, shellFloorZ, stepShell } from './shell'
import { flashFor, MUZZLE_FLASH_MS } from './shot-fx'

export type V3 = [number, number, number]

/**
 * Muzzle attach point on the avatar: the gun box sits at local (20, -8, 44) over the feet and its
 * front face is 15u long, so the tip is local (35, -8, 44), rotated by the avatar's yaw about z.
 * [U] exact attach point on the blocky avatar.
 */
export function muzzleWorld(feet: V3, yawDeg: number): V3 {
  const r = (yawDeg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const lx = 35
  const ly = -8
  return [feet[0] + lx * c - ly * s, feet[1] + lx * s + ly * c, feet[2] + 44]
}

export interface TpFlash {
  pos: V3
  /** Sprite size in world units, proportional to the [R] server intensity. */
  size: number
  until: number
}

export interface TpShell {
  shell: Shell
  /** Bounce plane: the shooter's feet z plus half the casing height, captured at the shot. */
  floor: number
}

interface PendingShell {
  at: number
  pos: V3
  vel: V3
  floor: number
}

/**
 * [U] Visual-only bound on live third-person casings (no sim effect). Casings live 1.5 s of game time, so the live
 * count is shooters x rate x 1.5 s. Worst 6v6 case: 12 firing x ~11 casings/s (M4A1 cyclic) x 1.5 s = ~200, so normal
 * full-fps play never reaches the cap. It only bites when the frame clock is clamped (MAX_FRAME_DT = 0.1 s) on a
 * very slow device, where game-time casings outlive wall time and pile up (observed once at ~2 fps: 246 meshes).
 * Past the cap the oldest casing drops first.
 */
export const MAX_TP_SHELLS = 200

export class ThirdPersonFx {
  private flashes: TpFlash[] = []
  private pending: PendingShell[] = []
  readonly shells: TpShell[] = []

  /** rand drives the [U] toss jitter only; injectable so tests are deterministic. */
  constructor(private readonly rand: () => number = Math.random) {}

  /** One 'shot' event from another player: flash now, brass on the [R] schedule. */
  onShot(nowMs: number, weaponId: string, silenced: boolean, feet: V3, yawDeg: number): void {
    const pos = muzzleWorld(feet, yawDeg)
    const flash = flashFor(weaponId, silenced)
    if (flash) this.flashes.push({ pos, size: flash.size, until: nowMs + MUZZLE_FLASH_MS })
    const delay = ejectDelayMs(weaponId)
    if (delay === null) return
    const r = (yawDeg * Math.PI) / 180
    // Right of the facing direction (yaw 0 faces +x, so right is -y), matching the own-brass toss.
    const right: V3 = [Math.sin(r), -Math.cos(r), 0]
    const j = () => this.rand() - 0.5
    const vel: V3 = [right[0] * (90 + j() * 40), right[1] * (90 + j() * 40), 70 + j() * 30]
    this.pending.push({ at: nowMs + delay, pos, vel, floor: shellFloorZ(feet[2]) })
  }

  /** Per frame: expire flashes, release due brass, step and retire live casings. */
  onTick(nowMs: number, dtMs: number): void {
    this.flashes = this.flashes.filter((f) => f.until > nowMs)
    const due = this.pending.filter((p) => p.at <= nowMs)
    this.pending = this.pending.filter((p) => p.at > nowMs)
    for (const d of due)
      this.shells.push({ shell: { pos: d.pos, vel: d.vel, ageMs: 0 }, floor: d.floor })
    if (this.shells.length > MAX_TP_SHELLS)
      this.shells.splice(0, this.shells.length - MAX_TP_SHELLS)
    const dt = dtMs / 1000
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i] as TpShell
      sh.shell = stepShell(sh.shell, dt, sh.floor)
      if (shellAlpha(sh.shell.ageMs) <= 0) this.shells.splice(i, 1)
    }
  }

  activeFlashes(): readonly TpFlash[] {
    return this.flashes
  }
}
