// First-person viewmodel shapes as plain data (no three.js), so the shape contract is testable.
//
// FIDELITY (issue #16):
//  - Silencer visible on the USP and M4A1 viewmodel when fitted: REFERENCE behavior (real CS
//    shows it). It doubles as the silencer-state indicator.
//  - Exact gun shapes, proportions and colors: our INTERPRETATION of a block-built look, not
//    measured from the reference game.
//
// Coordinates are "gun space" in game units: x right, y up, z BACK toward the player, so the
// muzzle points to -z. Every part is an axis-aligned box centered on `pos`, tilted by `rotX`
// radians (about x) when set.

export type Rgb = number

export interface Part {
  name: string
  size: [number, number, number]
  pos: [number, number, number]
  color: Rgb
  rotX?: number
}

export type ViewKind = 'usp' | 'glock' | 'm4a1' | 'awp' | 'knife' | 'generic'

const SKIN = 0xd9a77c
const SLEEVE = 0x3b4a3a
const STEEL = 0x2b2b30
const DARK = 0x18181b
const POLY = 0x3a3a3f

/** Maps a sim weapon id to a viewmodel shape. Unknown weapons get a generic block gun. */
export function viewKind(weaponId: string): ViewKind {
  switch (weaponId) {
    case 'usp':
      return 'usp'
    case 'glock18':
      return 'glock'
    case 'm4a1':
      return 'm4a1'
    case 'awp':
      return 'awp'
    case 'knife':
      return 'knife'
    default:
      return 'generic'
  }
}

/** Only these shapes can carry a silencer (sim: weapons with a `silencer` entry that we model). */
export const SILENCEABLE: readonly ViewKind[] = ['usp', 'm4a1']

const hand = (z: number, y = -6.4): Part => ({
  name: 'hand',
  size: [3.4, 3.4, 4],
  pos: [0, y, z],
  color: SKIN,
})
const arm = (z: number): Part => ({
  name: 'sleeve',
  size: [4.2, 4.2, 14],
  pos: [1.2, -11, z],
  color: SLEEVE,
  rotX: -0.5,
})

const BODY: Record<ViewKind, Part[]> = {
  usp: [
    { name: 'slide', size: [3, 3.2, 13], pos: [0, 0, -6.5], color: STEEL },
    { name: 'frame', size: [2.8, 1.8, 11], pos: [0, -2.4, -5.5], color: POLY },
    { name: 'grip', size: [2.6, 7, 3.4], pos: [0, -6, -0.5], color: POLY, rotX: 0.25 },
    { name: 'guard', size: [2.4, 0.8, 4], pos: [0, -4, -7.5], color: POLY },
    { name: 'sight', size: [0.8, 0.9, 0.9], pos: [0, 2, -12], color: DARK },
    hand(-0.2),
    arm(6),
  ],
  glock: [
    { name: 'slide', size: [2.8, 3, 11], pos: [0, 0, -5.5], color: 0x3c3f45 },
    { name: 'frame', size: [2.8, 2, 9], pos: [0, -2.4, -4.5], color: DARK },
    { name: 'grip', size: [2.6, 6.5, 3.2], pos: [0, -5.8, -0.3], color: DARK, rotX: 0.2 },
    { name: 'guard', size: [2.4, 0.8, 3.5], pos: [0, -4, -6.5], color: DARK },
    { name: 'sight', size: [0.8, 0.9, 0.9], pos: [0, 1.9, -10], color: 0xd9d9d9 },
    hand(-0.1),
    arm(6),
  ],
  m4a1: [
    { name: 'receiver', size: [3.6, 4.6, 15], pos: [0, 0, -7], color: STEEL },
    { name: 'handle', size: [2, 1.8, 9], pos: [0, 3.2, -7], color: DARK },
    { name: 'guard', size: [3.4, 3.4, 12], pos: [0, -0.3, -20.5], color: 0x2a2a2f },
    { name: 'barrel', size: [1.2, 1.2, 6], pos: [0, -0.3, -29], color: DARK },
    { name: 'mag', size: [2.6, 9, 3.6], pos: [0, -7, -9], color: DARK, rotX: -0.2 },
    { name: 'grip', size: [2.6, 6, 3], pos: [0, -5.2, -1.5], color: DARK, rotX: 0.3 },
    { name: 'stock', size: [3, 4.6, 10], pos: [0, -0.8, 6.5], color: POLY },
    hand(-14.5, -3.2),
    arm(8),
  ],
  awp: [
    { name: 'stock', size: [3.8, 6, 15], pos: [0, -1.2, 3], color: 0x2f4a2f },
    { name: 'receiver', size: [3.6, 4.4, 13], pos: [0, 0.4, -9], color: 0x34523a },
    { name: 'barrel', size: [2, 2, 26], pos: [0, 0.6, -28], color: DARK },
    { name: 'muzzle', size: [2.8, 2.8, 3], pos: [0, 0.6, -42.5], color: STEEL },
    { name: 'scope', size: [3, 3, 14], pos: [0, 5, -9], color: DARK },
    { name: 'lens', size: [3.4, 3.4, 2], pos: [0, 5, -16.8], color: 0x6fa8c8 },
    { name: 'bolt', size: [1, 1, 4], pos: [3, 1.2, -4], color: STEEL },
    { name: 'mag', size: [2.6, 3.5, 6], pos: [0, -3.4, -10], color: DARK },
    hand(-14, -3.2),
    arm(8),
  ],
  knife: [
    { name: 'blade', size: [0.6, 3.4, 15], pos: [0, 1.2, -10], color: 0xcfd3d8 },
    { name: 'spine', size: [0.9, 0.8, 12], pos: [0, 3, -8.5], color: 0x8a8f96 },
    { name: 'guard', size: [3.4, 1.2, 1.2], pos: [0, 0, -2.2], color: STEEL },
    { name: 'handle', size: [1.8, 2.4, 6], pos: [0, 0, 1.2], color: 0x4b3321 },
    { name: 'hand', size: [3.4, 3.4, 4], pos: [0, 0, 1.2], color: SKIN },
    arm(8),
  ],
  generic: [
    { name: 'body', size: [3, 4, 16], pos: [0, 0, -7], color: STEEL },
    { name: 'barrel', size: [1.4, 1.4, 8], pos: [0, 0.4, -19], color: DARK },
    { name: 'grip', size: [2.6, 6, 3], pos: [0, -5, -1], color: POLY, rotX: 0.25 },
    hand(-1),
    arm(6),
  ],
}

const SILENCER: Partial<Record<ViewKind, Part[]>> = {
  usp: [
    // fills the gap from the slide front to the new muzzle; thicker than the slide stub so it reads
    { name: 'silencer', size: [2.9, 2.9, 12], pos: [0, 0.1, -19.2], color: 0x8a8a96 },
    { name: 'silencer-ring', size: [3.3, 3.3, 1], pos: [0, 0.1, -13.6], color: 0xd0d0da },
    { name: 'silencer-ring', size: [3.3, 3.3, 1], pos: [0, 0.1, -24.8], color: 0xd0d0da },
  ],
  m4a1: [
    // wider and lighter than the handguard so it reads as a separate part
    { name: 'silencer', size: [3.8, 3.8, 16], pos: [0, -0.3, -34.7], color: 0x8a8a96 },
    { name: 'silencer-ring', size: [4.2, 4.2, 1], pos: [0, -0.3, -27.2], color: 0xd0d0da },
    { name: 'silencer-ring', size: [4.2, 4.2, 1], pos: [0, -0.3, -42.2], color: 0xd0d0da },
  ],
}

/** Every box to draw for the held weapon in the given silencer state. */
export function viewParts(weaponId: string, silenced: boolean): Part[] {
  const kind = viewKind(weaponId)
  const parts = BODY[kind]
  const sil = silenced ? (SILENCER[kind] ?? []) : []
  // M4A1: the bare barrel is covered by the silencer, so drop it when fitted.
  const body = sil.length && kind === 'm4a1' ? parts.filter((p) => p.name !== 'barrel') : parts
  return [...body, ...sil]
}

export function hasSilencer(parts: Part[]): boolean {
  return parts.some((p) => p.name === 'silencer')
}

/** The part of a snapshot the viewmodel reads. */
export interface ViewSource {
  alive: boolean
  weapon: string
  silenced: boolean
  scoped: number
}

export interface ViewState {
  weapon: string
  silenced: boolean
  visible: boolean
}

/** What the viewmodel shows: hidden when there is no player, when dead, and while scoped. */
export function viewState(me: ViewSource | undefined): ViewState {
  if (!me) return { weapon: 'knife', silenced: false, visible: false }
  return { weapon: me.weapon, silenced: me.silenced, visible: me.alive && me.scoped === 0 }
}
