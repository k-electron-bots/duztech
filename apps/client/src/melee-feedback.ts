// Server melee event -> sounds (row 1.166). The reference broadcasts no per-swing event:
// CKnife::WeaponAnimation (wpn_knife.cpp:103-117, the PLAYBACK_EVENT_FULL at :113) is NOXREF and
// uncalled, so cs16-client EV_Knife never fires in the real game. The reference presents a swing
// through SendWeaponAnim plus server EMIT_SOUND: knife_slash1/2 only on a miss (:342 swing, :527
// stab), knife_hit1-4 on a player-hit swing (:414-417), knife_stab.wav on a player-hit stab
// (:601), knife_hitwall1 on a world hit (:458, :641). The sim's melee event replicates those
// outcomes; this maps them to the local sound ids.
//
// Own-id dedupe: one's own whoosh was predicted at the press (fire-feedback.ts), so a miss event
// for the local player plays nothing. Recorded DEVIATION: the prediction cannot know the trace,
// so an own swing that turns out to hit has already played a whoosh the reference does not play;
// the hit sound then plays on top, for everyone, because the client never predicts traces.

import type { SoundId } from './sfx'

export interface MeleeEventView {
  id: number
  stab: boolean
  hit: 'none' | 'world' | 'player'
  from: [number, number, number]
}

/** The sounds a replicated melee event plays locally, in order. Volume/distance are the caller's. */
export function meleeEventSounds(e: MeleeEventView, myId: number): SoundId[] {
  const out: SoundId[] = []
  if (e.id !== myId && e.hit === 'none') out.push('knife_swing')
  if (e.hit === 'player') out.push(e.stab ? 'knife_stab' : 'knife_hit')
  else if (e.hit === 'world') out.push('knife_hitwall')
  return out
}
