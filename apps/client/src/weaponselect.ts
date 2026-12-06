// Weapon selection HUD state, ported from cs16-client cl_dll/ammo.cpp. [R] source-read, not played.
//  - SelectSlot (437-500): a slot key highlights the first weapon in its bucket; with hud_fastswitch on and only
//    one weapon in the bucket it switches at once.
//  - UserCmd_NextWeapon / PrevWeapon (904-983): the wheel moves the highlight (no switch); it wraps.
//  - Think (361-405): the next attack press confirms the highlight (ServerCmd weapon name) and is swallowed.
// One weapon per bucket in this arena: slot 1 primary (bucket 0), 2 pistol (bucket 1), 3 knife (bucket 2).

export type Slot = 1 | 2 | 3
/** null = nothing highlighted, 'menu' = list open with no weapon (gpActiveSel == 1), else the highlighted slot. */
export type SelectState = Slot | 'menu' | null

const SLOTS: Slot[] = [1, 2, 3]

export function slotKey(
  state: SelectState,
  key: number,
  held: readonly Slot[],
  fastSwitch: boolean,
): { state: SelectState; send?: Slot } {
  if (key < 1 || key > 3) return { state }
  const slot = key as Slot
  const has = held.includes(slot)
  if (fastSwitch && has) return { state: null, send: slot } // a stale wheel highlight must not survive // single weapon per bucket: direct
  if (has) return { state: slot }
  return { state: fastSwitch ? null : 'menu' }
}

/** [ = invprev, ] = invnext (stock default binds): the same highlight move as the wheel. */
export function bracketKey(
  code: string,
  state: SelectState,
  active: Slot,
  held: readonly Slot[],
): SelectState {
  if (code === 'BracketLeft') return wheelPrev(state, active, held)
  if (code === 'BracketRight') return wheelNext(state, active, held)
  return state
}

function from(state: SelectState, active: Slot): Slot {
  return typeof state === 'number' ? state : active
}

export function wheelNext(state: SelectState, active: Slot, held: readonly Slot[]): SelectState {
  const cur = from(state, active)
  const order = SLOTS.filter((s) => held.includes(s))
  if (order.length === 0) return null
  return order.find((s) => s > cur) ?? (order[0] as Slot)
}

export function wheelPrev(state: SelectState, active: Slot, held: readonly Slot[]): SelectState {
  const cur = from(state, active)
  const order = SLOTS.filter((s) => held.includes(s))
  if (order.length === 0) return null
  return [...order].reverse().find((s) => s < cur) ?? (order[order.length - 1] as Slot)
}

/** The attack press with a highlight open: send the highlighted weapon (if any), clear it, swallow the press. */
export function confirmSelect(state: SelectState): {
  state: SelectState
  send?: Slot
  swallowed: boolean
} {
  if (state === null) return { state, swallowed: false }
  if (state === 'menu') return { state: null, swallowed: true }
  return { state: null, send: state, swallowed: true }
}

/**
 * The list closes by itself after a few seconds without input, so a stale highlight cannot swallow the
 * next shot (it sent "switch to knife" instead of firing after a wheel-up from the AWP). Stock closes
 * the list on a timer; the value is INFERRED at 3 s with a pinned band of 2-5 s (judge 12-05): it lives in the
 * closed client.dll, and cs16-client uses a divergent 3-frame flash (ammo.cpp:399). One stock-client timing
 * re-pins it. Every highlight move restarts the clock.
 */
export const SELECT_TIMEOUT_MS = 3000
export function expireSelect(state: SelectState, since: number, now: number): SelectState {
  return state !== null && now - since >= SELECT_TIMEOUT_MS ? null : state
}

/** UserCmd_Close: escape drops the highlight. */
export function closeSelect(_state: SelectState): SelectState {
  return null
}

// ---- preferences ----
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void }
const store = (s?: Store): Store | undefined => {
  try {
    return s ?? globalThis.localStorage
  } catch {
    return undefined
  }
}
/** _cl_autowepswitch (stock default 1). */
export function loadAutoSwitch(s?: Store): 0 | 1 {
  try {
    return store(s)?.getItem('duzAutoSwitch') === '0' ? 0 : 1
  } catch {
    return 1
  }
}
export function saveAutoSwitch(v: 0 | 1, s?: Store): void {
  try {
    store(s)?.setItem('duzAutoSwitch', String(v))
  } catch {}
}
/**
 * hud_fastswitch: stock default is 0 (cs16-client ammo.cpp:281, a slot key highlights and a click confirms).
 * Karim-approved deviation 12-05: default ON (slot keys switch at once); an explicit OFF is honored.
 */
export function loadFastSwitch(s?: Store): boolean {
  try {
    return store(s)?.getItem('duzFastSwitch') !== '0'
  } catch {
    return true
  }
}
export function saveFastSwitch(v: boolean, s?: Store): void {
  try {
    store(s)?.setItem('duzFastSwitch', v ? '1' : '0')
  } catch {}
}
