# Glock-18 burst-fire mode and semi cycle (spec, issue #22)

Tags: VERIFIED = measured on the stock reference server binary (rig). [R] = published
reverse-engineered sources. UNVERIFIED = chosen by the port, not measured. Desktop only.
Binary beats sources where the rig measured a difference (same doctrine as the 3.0 s round dwell).

## Behavior

- Toggle: secondary attack (attack2) toggles burst mode; secondary refire gate 0.3 s (30 ticks).
  VERIFIED. The toggle is refused while rounds of a burst are still pending (3 ticks).
  UNVERIFIED: whether the reference also refuses a toggle during the rest of the 0.5 s burst gate
  (the port allows it once the 0.3 s secondary gate allows it).
- Burst: with burst mode on, one primary press fires exactly 3 rounds, 10 ms apart (1 tick).
  VERIFIED on the binary. Source-consistent: the glock's ItemPostFrame (weapons.cpp:990-992)
  calls FireRemaining with NO time comparison (only the Famas checks time), so the source also
  fires the follow-ups on the next frame; the 0.1 s stored in shootTime is ignored for the
  glock. 1-tick spacing is source-correct.
- Each burst round is a full shot: ammo, spread, accuracy decay and shot counter advance for every
  round. The burst ends early when the magazine empties, a reload starts, or the weapon is switched.
- Burst mode uses its own accuracy factor table [R] (source-read, wpn_glock18.cpp
  PrimaryAttack ~114-153): air 1.2 / move 0.185 / duck 0.095 / stand 0.3, vs semi
  air 1.0 / move 0.165 / duck 0.075 / stand 0.1. spread = k * (1 - acc) in both modes;
  'moving' is any 2D velocity > 0. No burst-spread rig measurement exists yet.
- Burst refire gate: 0.5 s from the press (`gateTicks: 50`), follow-up rounds do not reset it.
  Rig-bracketed (0.43, 0.52] s: presses at 0.21 s and 0.43 s were blocked, at 0.52 s and 0.92 s fired.
  The exact value inside the bracket is not measured; 0.5 s is the number the sources suggest.
- Semi mode fires on the press edge only (VERIFIED: no hold autorefire).
- Semi cycle: 0.15 s (15 ticks), the sources' value [R]. The rig bracket is (0.10, 0.17] s and a
  precision pass is queued. An earlier version of this port claimed 0.2 s from rig frames
  300/320/340/360; that claim was retracted (those were tap spacing, not the cycle). The recorded
  17-tick glock captures (`glock-harness.test.ts`) fire 8 of 8 under 15 ticks, consistent with this.
- A Glock kept across a new round (survivor) stays in its burst/semi mode; a pending burst does not
  carry (UNVERIFIED, follows the source-style rule that survivors keep their guns).

## Open

- Semi cycle exact value inside (0.10, 0.17] s: row 1.17 stays OPEN until the precision pass.
- Burst gate exact value inside (0.43, 0.52].
- Toggle during the burst gate (see above).
- HUD indicator of the current mode (snapshot does not carry it): follow-up coverage row.

## Evidence

`packages/sim/test/glock-burst.test.ts`: toggle and 0.3 s gate; USP unaffected; burst of exactly 3 on
consecutive ticks; semi single shot (blocked at +14, fires at +15), edge-only; 17-tick captures 8/8;
0.5 s taps 5/5 full bursts, blocked inside the gate, gate runs from the press; every round advances
shot counter, last-shot tick and accuracy decay; reload mid-burst cancels; ammo use and short magazine;
toggle back; game-loop shot events; weapon switch drops a burst; new round keeps the mode. Mutations
(rounds, spacing, toggle gate, reload check, gate reset, accuracy/shot counter skipped) each fail tests.
