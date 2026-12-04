// Player mouse sensitivity setting (row 1.176). Stock cvar `sensitivity` default is 3.
// The range is a UI bound [U]: the stock cvar has no upper limit in the client source.

export const DEFAULT_SENSITIVITY = 3
export const MIN_SENSITIVITY = 0.1
export const MAX_SENSITIVITY = 20
export const SENSITIVITY_STORAGE_KEY = 'duzSensitivity'

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void }

function defaultStore(): Store | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export function clampSensitivity(v: number): number {
  return Math.min(MAX_SENSITIVITY, Math.max(MIN_SENSITIVITY, v))
}

/** Parse a stored or typed value; anything not a positive finite number is the stock default. */
export function parseSensitivity(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === '') return DEFAULT_SENSITIVITY
  const v = Number(raw)
  if (!Number.isFinite(v) || v <= 0) return DEFAULT_SENSITIVITY
  return clampSensitivity(v)
}

export function loadSensitivity(storage?: Store): number {
  try {
    return parseSensitivity((storage ?? defaultStore())?.getItem(SENSITIVITY_STORAGE_KEY))
  } catch {
    return DEFAULT_SENSITIVITY
  }
}

export function saveSensitivity(v: number, storage?: Store): void {
  try {
    ;(storage ?? defaultStore())?.setItem(SENSITIVITY_STORAGE_KEY, String(clampSensitivity(v)))
  } catch {
    // storage blocked: the setting still applies for this session
  }
}
