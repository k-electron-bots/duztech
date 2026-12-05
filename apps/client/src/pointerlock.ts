// Pointer lock needs a user gesture, so it cannot be taken silently at match start. We ask for it inside every
// gesture that leads into play (the lobby join click, picking a team or a look, the first click in the window)
// and show a clear prompt whenever play is on but the mouse is not captured. Playtest bug 12-05: the match
// started with a free mouse and the only hint was a small line in the sensitivity panel.

export interface LockState {
  playing: boolean
  locked: boolean
  /** The team menu or the appearance picker is open: those own the mouse, no prompt. */
  overlayOpen: boolean
}

/** Whether the "click to capture the mouse" prompt shows. */
export function lockPromptVisible(s: LockState): boolean {
  return s.playing && !s.locked && !s.overlayOpen
}

/** Whether a gesture handler should ask the browser for the lock now. */
export function shouldRequestLock(s: LockState & { overlayOpen: boolean }): boolean {
  return s.playing && !s.locked
}
