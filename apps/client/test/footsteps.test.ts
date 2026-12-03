import { describe, expect, it } from 'vitest'
import { SOUND_SPECS, stepSoundId } from '../src/sfx'

// Row 1.51: one placeholder sample per step surface class; the event volume scales at play time.
describe('footstep placeholder samples (row 1.51)', () => {
  it('every step surface class maps to a registered sample', () => {
    for (const s of ['concrete', 'metal', 'grate', 'tile', 'slosh', 'dirt', 'vent', 'water']) {
      const id = stepSoundId(s)
      expect(SOUND_SPECS[id], s).toBeDefined()
    }
  })
})
