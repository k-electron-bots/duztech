import { describe, expect, it } from 'vitest'
import { meleeEventSounds } from '../src/melee-feedback'

// Row 1.166, judge review of #510: the sound mapping mirrors the reference's server EMIT_SOUND
// outcomes - a whoosh (slash1/2) only on a miss, knife_hit1-4 on a player-hit swing,
// knife_stab.wav on a player-hit stab, knife_hitwall1 on a world hit - with the local player's own
// whoosh deduped (predicted at the press). Mutations this file is known to go red under
// (demonstrated locally): dropping the own-id dedupe, whooshing on remote hits, mapping a stab
// player-hit to knife_hit, and mapping a world hit to knife_hit.
const ev = (id: number, stab: boolean, hit: 'none' | 'world' | 'player') => ({
  id,
  stab,
  hit,
  from: [0, 0, 0] as [number, number, number],
})

describe('melee event sounds (row 1.166)', () => {
  it('own events play no whoosh (predicted at the press); the hit sounds still play', () => {
    expect(meleeEventSounds(ev(7, false, 'none'), 7)).toEqual([])
    expect(meleeEventSounds(ev(7, false, 'player'), 7)).toEqual(['knife_hit'])
    expect(meleeEventSounds(ev(7, true, 'player'), 7)).toEqual(['knife_stab'])
    expect(meleeEventSounds(ev(7, false, 'world'), 7)).toEqual(['knife_hitwall'])
  })

  it('a remote miss whooshes, swing or stab; a remote hit plays only the hit sound', () => {
    expect(meleeEventSounds(ev(8, false, 'none'), 7)).toEqual(['knife_swing'])
    expect(meleeEventSounds(ev(8, true, 'none'), 7)).toEqual(['knife_swing'])
    expect(meleeEventSounds(ev(8, false, 'player'), 7)).toEqual(['knife_hit'])
    expect(meleeEventSounds(ev(8, true, 'player'), 7)).toEqual(['knife_stab'])
    expect(meleeEventSounds(ev(8, false, 'world'), 7)).toEqual(['knife_hitwall'])
    expect(meleeEventSounds(ev(8, true, 'world'), 7)).toEqual(['knife_hitwall'])
  })
})
