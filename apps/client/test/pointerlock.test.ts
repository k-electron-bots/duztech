import { describe, expect, it } from 'vitest'
import { lockPromptVisible, shouldRequestLock } from '../src/pointerlock'

describe('pointer lock prompt (playtest 12-05)', () => {
  it('prompts when playing without the lock and no overlay is open', () => {
    expect(lockPromptVisible({ playing: true, locked: false, overlayOpen: false })).toBe(true)
  })
  it('no prompt in the lobby, while locked, or behind an overlay', () => {
    expect(lockPromptVisible({ playing: false, locked: false, overlayOpen: false })).toBe(false)
    expect(lockPromptVisible({ playing: true, locked: true, overlayOpen: false })).toBe(false)
    expect(lockPromptVisible({ playing: true, locked: false, overlayOpen: true })).toBe(false)
  })
  it('a gesture asks for the lock only while playing and not yet locked', () => {
    expect(shouldRequestLock({ playing: true, locked: false, overlayOpen: false })).toBe(true)
    expect(shouldRequestLock({ playing: true, locked: true, overlayOpen: false })).toBe(false)
    expect(shouldRequestLock({ playing: false, locked: false, overlayOpen: false })).toBe(false)
  })
})
