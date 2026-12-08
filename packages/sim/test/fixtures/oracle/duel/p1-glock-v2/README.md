# P1 glock18 v2 capture

Rig md5: 40 ms and 50 ms runs 9fae18bda269e26fa6a452a47549c26c. 10 ms runs (m10-*) 8af9451e10067885e5bd2eef88d6cedd = same plus an env-gated DUZPM log line in pm_shared.cpp (DUZ_PMLOG, unset in the capture). Patch in ../rig-duel.patch.txt does not yet include the DUZPM line.


Same setup as ../p1-glock (ent 1 T glock18 hp 100 at -2499.99,-987.99,-27.9688 yaw 0; ent 2 CT usp hp 9999 idle 570 u away). Script `gen.py.txt SEED MSEC` (MSEC 10: every 40 ms-authored row repeated 4 times with the same buttons/view/movement, 2684 rows; MSEC 40/50: 671 rows) = v1 plus: forward walk fwd 400 with taps, one duck-jump (btn 6), yaw 37 / pitch -12 taps, pitch +25 taps. Every row sets absolute pitch/yaw. 671 rows. Segment start rows: `segments.txt`. Target idle script: `target.m40.in2.csv` / `target.m50.in2.csv` (only the first N rows are consumed; the rest idle).

Files per run `m<MSEC>-s<SEED>-r<N>`: `.in1.csv`, `.out1.csv` (shooter), `.out2.csv` (target), `.events.txt` (DUZFB/DUZDMG/DUZKILL). `md5sums.txt` has the md5 of every file. Formats: ../README.md.

## Repeats (MEASURED, byte diff of the committed files)
| cell | runs | out1 | out2 | events |
|---|---|---|---|---|
| 40 ms seed 0 | 3 | identical | identical | identical |
| 40 ms seed 1 | 3 | identical | NOT identical | identical |
| 40 ms seed 12345 | 3 | identical | identical | identical |
| 50 ms seed 0 | 2 | identical | identical | identical |
| 10 ms seed 0 (PRIMARY cell for weapons) | 2 | identical | identical | identical |

Seed 1 target diff: only column punchx, 6 rows from row 362 (victim view punch after a hit), values -11.4400 / -11.3626 / -11.3638 in runs 1/2/3. Position, health, armor, flags, clip and all events are identical in the 3 runs. Cause NOT yet traced. Do not treat victim punch as repeatable until traced. Shooter punch, acc, clip, shots, nextprimary, nextattack, DUZFB x,y and dir are identical in every repeat above.

No bounds derived. No sim comparison. No ledger rows.

## Victim punchx trace (in progress, NOT resolved)
Quarantined: seed 1 target (`m40-s1-r*.out2.csv`) column punchx on the 6 rows after the hit at row 361 (see table). Everything else is exact.
Findings so far (MEASURED from a rig log of PM_CheckParameters): ReGameDLL calls PM_DropPunchAngle in PM_CheckParameters BEFORE it sets pmove->frametime = msec*0.001, so the decay step uses the previous pmove call's frametime (pmove is shared by all players). The log shows ft=0.040000 at the victim's decay on the hit row, yet the punch goes -12.0000 -> -11.4293 in that run (formula would give -11.36), and the CSV shows -11.4400 / -11.3626 / -11.3638 in three runs. So something other than this step also changes the victim punch on that row; I have not found it. No rig change made for it yet.
