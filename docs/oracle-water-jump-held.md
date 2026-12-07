# Held jump in water: rest vs forward 250 (rig, aim_duztec) - issue #43 row 1.10 discriminator

Label: VERIFIED (measurement, committed fixtures). Rig: ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks, cs.so md5 7f1976f764b997bf05e845841f9d1687, map aim_duztec (bsp md5 d7acceed15d31d80285eb400c5ebc435), one bot, USP, DUZ_SETPOS (-1792,-700,-150), jump held (btn 2) for all 120 rows, msec 10. Episode (a) `water-jump-rest`: no other input. Episode (b) `water-jump-fwd`: forward 250, yaw 0.

Issue #43 comment 7387804562 recorded 1.10 as "jump in water, held 120 ticks, from rest at z -150: press tick vz 95.99, 92.15, 88.47... no second impulse while key stays held" (raw CSV never committed). The bank-jump episode of docs/oracle-water-climbout.md showed vz 96.0 constant with jump held and forward 250. These discriminating captures settle it.

## Results
- (a) rest, no forward: vz 96.00 on EVERY row 0-89 (waterlevel 3 then 2), bt=2 and oldbt=2 on every row. No decay. The bot rises from z -149.0 to about -62.7, surfaces (wl 1 at about row 90, vz 88 then falling), and sinks back; no waterjump (mid-channel, no wall within 24 u).
- (b) forward 250: vz 96.00 on every row until the wall; waterlevel 2 at row 71, waterjump armed row 72 (wjt 2000, vz 216.0), wl 0 at row 96, grounded near row 110 at x -1668.5. Same as the bank-jump episode.

## Supersedes

This measurement replaces the pin in issue #43 comment 7387804562, recorded on ledger row 1.10 as "jump in water, held 120 ticks, from rest at z -150: press tick vz 95.99, 92.15, 88.47... no second impulse while key stays held" (raw CSV never committed). The 1.10 record is SUPERSEDED by the committed fixtures here (`water-jump-rest`, `water-jump-fwd`): held jump in water re-fires the swim-up impulse every frame (constant post-friction vz 96.0). The ledger row itself is owned by the parity lane; the supersede note and the pointer to this doc belong on row 1.10.

## Conclusion
The 1.10 record does not reproduce on this rig: held jump in water gives the swim-up impulse EVERY frame, at rest and with forward input. Movement input is not a precondition. Source [S]: PM_Jump's water branch sets `pmove->velocity[2] = 100` for CONTENTS_WATER at waterlevel >= 2 with no oldbuttons latch in that path (pm_shared.cpp:2659-2675; the `oldbuttons |= IN_JUMP` latch exists only in the dead branch and the land-jump path); PM_WaterMove friction then scales 100 by 0.96 to the constant 96.0 logged after the frame (pm_shared.cpp:1427). This supports the implementer-11 replica fix (remove the !jumpHeld gate).

Limits: one water type (CONTENTS_WATER), one start point, jump held from row 0 (no mid-swim press tested); the 96.0 value is post-friction.
