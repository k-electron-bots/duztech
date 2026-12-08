# kb-flip: m4a1 KickBack direction-flip cells (pinned draws with forced zeros)

Oracle: ReGameDLL source build on retail HLDS, aim_duztec, cs.so 578de5a4703dd9cfb6d9824058c768c7 (patch: ../rig-duel.patch.txt). Setup as ../flinch-large/README.md: shooter ent 1 m4a1 (auto, unsilenced) at x -2129.99, victim ent 2 usp standing idle, seed 1, 10 ms rows, stream-driven bot_add fake clients, no bot AI. Generators gen-lf.py.txt (env HOLD = attack hold ms), run-lf.sh.txt.

## Rig controls (env-gated, DUZ_DUEL)
- DUZ_KBSEED: draw seed = 0xD1000 + KBSEED*7919 + k (corrected: that first rig used *65536, which has no effect because only the low 8 bits of a shared-RNG seed matter, see docs/oracle-rng-inventory.md). Default 0 reproduces the earlier stream (3,5,6,1,...). Not used in these cells.
- DUZ_KBZERO=list of k: forces the k-th draw (0-based, shot k+1) to 0, which makes KickBack flip m_iDirection. Logged in the DUZKB line (draw=0).
These are a priori cells chosen before capture, per judge: zero at shot 2 (k=1), zero at shot 5 (k=4), zeros at shots 1 and 2 back to back (k=0,1), and a long burst with natural draws.

## Cells (seed 1, n=2 each, r1 vs r2 MEASURED identical: events with t/eng/frame dropped, out1 on common rows)
| cell | KBZERO | hold ms | shots (DUZKB) | draws | punchx min | punchy min / max |
|---|---|---|---|---|---|---|
| kb-z1 | 1 | 350 | 4 | 3,0,6,1 | -2.3709 | -0.38 / 0.5439 |
| kb-z4 | 4 | 620 | 7 | 3,5,6,1,0,4,2 | -3.5 | -0.7991 / 0.3718 |
| kb-z01 | 0,1 | 350 | 4 | 0,0,6,1 | -2.3709 | -0.5439 / 0.38 |
| kb-burst | none | 2400 | 27 | 3,5,6,1,5,4,2,0,7,4,2,0,5,6,4,6,6,7,6,1,2,6,7,5,7,1,7 | -3.5 | -2.25 / 0.9836 |
All DUZKB lines: range=7, weapon=22, site=765. In kb-burst the natural draws include 0 at k=7 and k=11 (two flips) and draws 6 and 7 elsewhere. Limits: the draw range was 7 in every shot (draws 0..7 are all valid, 8 values); only the m4a1 unsilenced branch is covered; the clamp values (punchx -3.5 and the lateral extremes) are recorded, not derived. Whether the sim reproduces the flip and the lateral/up clamps is for the sims and parity lanes to replay; punch angles per tick are in out1 columns punchx, punchy. Row counts differ by 0-3 between r1 and r2 (wall-clock end), common rows equal.
