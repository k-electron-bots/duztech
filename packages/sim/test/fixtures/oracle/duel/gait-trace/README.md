# ent2 gait/activity trace (DUZGAIT), neutral rig diagnostic

Sims, not bots. bot_add creation, AI skipped under DUZ_DUEL, no bot AI. ReGameDLL source build on retail HLDS, aim_duztec, p1-glock-v2, msec 10, same fixture env as stage1-capture.

## Rig change (read-only, gated on DUZ_DUEL, ent2 only, no RNG)

Hunk: `../rig-duel.patch-gaitdiag-hunk.txt` (player.cpp + cbase.cpp; applies on top of rig-duel.patch.txt plus rig-duel.patch-atfire-hunk.txt, both kept). cs.so md5 4460bd2b... -> b71a256e2cf4d20b0686c4ca24cb0fbe.

- `DUZGAIT PTEND`: printed at the very end of CBasePlayer::PostThink (after the SetAnimation calls, StudioFrameAdvance and StudioProcessGait), ent2 every tick.
- `DUZGAIT FIRE`: printed at the top of FireBullets3 (next to DUZPOSEF), for ent2, every shot.
- Fields: t, gaitseq, act (m_Activity), ideal (m_IdealActivity), onground (FL_ONGROUND), seq, vel x,y, hopFirst, leapFirst.
- hopFirst/leapFirst come from a separate pure scan of the model's sequence table (first sequence index whose activity is ACT_HOP / ACT_LEAP); it never calls LookupActivity and never touches the RNG.
- `DUZGAITSEQ` (once, `gaitseq-table.txt`): numseq=111, nHop=1 (seq6, actweight 1), nLeap=1 (seq7, actweight 1). So LookupActivity(ACT_HOP) is always seq 6 and LookupActivity(ACT_LEAP) always seq 7 for this model (the RNG draw selects among one candidate). Note SetAnimation itself calls LookupActivity(ACT_HOP) and (ACT_LEAP) every call (player.cpp ~2683), consuming 2 RNG draws each; that is existing behavior and untouched.

## Neutrality proof (MEASURED)

Out1/out2 csv md5 of the instrumented runs equal the committed stage1-capture r1 raw md5s: s0-l0 (n=1), s0-l2 (r1, r2), s4-l2 (r1, r2). Events (DUZFB/DMG/HITF/POSE/POSEF) identical r1==r2 and the event line counts equal the previous runs (s0-l0 268, s0-l2 366, s4-l2 367). See md5sums-raw.txt.

## Cells

s0-l2 and s4-l2, n=2 each. DUZGAIT lines within the cell (t 200 .. last csv row time) are byte-identical r1==r2 (s0-l2 4645 lines, s4-l2 4623). Lines after the csv end differ in length only (capture stopped at a different tick), and warm-up lines (t<100, setup) are engine-time and not committed. Committed: in-cell r1 trace gz (full) plus 1 s windows around the jump.

## Reading (MEASURED, the first two points; the rest labeled)

s0-l2 window 221.30-222.30:

- FIRE t=221.36: ent2 gaitseq=6 act=7 (ACT_HOP) ideal=7 onground=0. This is the value left by ent2's PTEND of t=221.35 (gaitseq=6 act=7). The shooter's FIRE line for a tick precedes ent2's PTEND line of that same tick in the stream, i.e. the FIRE sample is ent2's end-of-previous-tick value (player loop order ent1 before ent2).
- ent2 PTEND t=221.36 (same tick, after the FIRE): gaitseq=1 act=77 ideal=3 seq=99. So the revert 6 -> 1 happens in ent2's PostThink of the same tick as the shot that hit ent2, with m_Activity 77 and sequence 99 (INFERRED: act 77 is ACT_FLINCH by enum count, seq 99 the flinch sequence; the DUZDMG at that t is in events). act returns to 3 (ACT_WALK) with seq=19 five ticks later (t=221.41). gaitseq stays 1 through the rest of the jump (ideal stays 3, not ACT_HOP; onground stays 0 until landing).
- Later FIRE lines in the same jump (221.60, 221.85) read gaitseq=1 act=3.
  s4-l2 shows the same pattern: FIRE 207.26 gaitseq=6 act=7 onground=0, then act=77 seq=99 for ticks after the hit, then act=3.
