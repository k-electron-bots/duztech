# Flinch -> gait revert probe (neutral, read-only)

Sims, not bots. bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Same rig and fixture env as ../README.md.

Hunk: `../../rig-duel.patch-flinchprobe-hunk.txt` (player.cpp only; apply after the gaitdiag hunk). cs.so b71a256e... -> 52f47f2499d7449cdb98c664cf9444c8. DUZ_DUEL gated, ent2 only, no RNG, no state change.
Prints (DUZGAIT lines, same fields as gait-trace): `TD_PRE_F`/`TD_POST_F` and `TD_PRE_L`/`TD_POST_L` immediately around SetAnimation(PLAYER_FLINCH) / SetAnimation(PLAYER_LARGE_FLINCH) in TakeDamage; `SA_IN_a<N>`/`SA_OUT_a<N>` at entry and every exit of CBasePlayer::SetAnimation (a<N> = the PLAYER_ANIM argument: 0 IDLE, 2 JUMP, 7 FLINCH; in the s0-l2 trace the observed ones are a0, a2, a7). Every SetAnimation call for ent2 is printed (not only the flinch call), which is what exposes the writer.

Neutrality (MEASURED): out1/out2 csv md5 of s0-l2 and s4-l2, r1 and r2, equal the committed stage1-capture r1 raw md5s; events r1==r2 and line counts unchanged (366, 367). In-cell DUZGAIT lines (t 200..last csv time) r1==r2 on both cells (14295 and 14063 lines). md5sums-raw.txt.

Sequence at the s0-l2 flinch (r1; fields gaitseq/act/ideal), t=221.35 to 221.36:

- 221.35 SA_IN_a2 (JUMP) 1/3/3 -> SA_OUT_a2 6/7/7 (hop latched). Next PostThink SA_a0 6/7/7 in and out (no change).
- 221.36 TD_PRE_F 6/7/7. SA_IN_a7 6/7/7 -> SA_OUT_a7 gaitseq 6, act 77, ideal 77, seq 99. TD_POST_F 6/77/77 (so the flinch call itself does NOT touch gaitsequence).
- 221.36 same tick, ent2 PostThink: SA_IN_a0 (PLAYER_IDLE) 6/77/77 -> SA_OUT_a0 gaitseq=1 act=77 ideal=3. THIS is the writer of the revert.
- 221.37-221.40 SA_a0 in/out 1/77/3 (no change); 221.41 SA_OUT_a0 1/3/3 seq=19 (flinch sequence finished, m_Activity back to WALK).

Code path (INFERRED from reading player.cpp at the probe build, consistent with the values): SetAnimation case PLAYER_IDLE/WALK sets m_IdealActivity=ACT_WALK because the first test `FL_ONGROUND || (m_Activity != ACT_HOP && m_Activity != ACT_LEAP)` is true: the flinch call has already overwritten m_Activity with ACT_FLINCH (case ACT_FLINCH: m_Activity = m_IdealActivity), so the HOP/LEAP protection no longer applies. Then the `switch (m_IdealActivity)` ACT_WALK case skips its inner block because m_Activity is ACT_FLINCH and the sequence is not finished (`else animDesired = pev->sequence;`), and falls to the unconditional tail of that case: `if (speed > 135) pev->gaitsequence = LookupActivity(ACT_RUN); else pev->gaitsequence = LookupActivity(ACT_WALK);` (speed 0 here, ACT_WALK -> seq 1). That line sits after the guarded block, so it runs whether or not the guard passed.
