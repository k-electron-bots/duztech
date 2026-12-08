# duck-ledge: duck pressed while walking off the west plateau lip

Oracle: ReGameDLL source build on retail HLDS, map aim_duztec. Rig patch: ../rig-duel.patch.txt (now includes env-gated DUZ_DUCKLOG, cs.so md5 f96da7b7c2440aa89ba7f433154e7e29).
Setup condition: fake clients made with bot_add, driven only by input streams. Bot AI is skipped under DUZ_DUEL. No bot AI behavior is in this capture.

## Setup (all MEASURED, rig)
- Walker ent 1, usp, at (-2657, 37, 262) on the west plateau, yaw 180, forward 100. 1.0 s idle, then 3.0 s walking. IN_DUCK (4) is held from PRESS_MS after the walk starts (-1 = never).
- Ent 2 idle at (-1929.99, -987.99, -27.9688), hp 9999, usp.
- Cells: press P in {200, 400, 480, 560, 640} at 10 and 40 ms (n=2, r1/r2); P in {680, 700, 720} at 10 ms (n=2) and P=680 at 40 ms (n=2); baseline no duck (b10/b40 r1, p-1-m10/m40 r1/r2).
- Files: pP-mM-rR.{in1,out1,out2}.csv (streams in, per-tick state of ent 1 and 2), pP-mM-rR.events.txt (DUZDUCK per tick, DUZSTART, DUZSETUP, DUZPOSE0). gen.py/run.sh/batch.sh/an.py as .txt.

## Repeatability (n=2 per cell)
DUZDUCK lines and out1 rows are identical between r1 and r2 on all common rows (an.py `same` = True) in every cell. Row counts differ by 0 to 3 rows at 10 ms because the run ends by wall clock (SECS); compare common rows. Events files differ only in engine-time fields (DUZSETUP t, POSE0 frame, eng). Baseline cells b10, b40 are n=1 in the b* files plus r2 in p-1-*; the b* copies are r1.

## Table (rows are 1 per tick; press row, FL_DUCKING row, first airborne row)
| P ms | msec | press row | FL_DUCKING row | first airborne row | flags | viewz | bInDuck | flDuckTime | hull maxs z | x | origin z |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 200 | 10 | 120 | 161 | not in window | | | | | | | |
| 400 | 10 | 140 | 181 | not in window | | | | | | | |
| 480 | 10 | 148 | 189 | not in window | | | | | | | |
| 560 | 10 | 156 | 197 | not in window | | | | | | | |
| 640 | 10 | 164 | 205 | 305 | 24584 | 12.0000 | 0 | 0 | 32 | -2704.0098 | 242.0312 |
| 680 | 10 | 168 | 179 | 178 | 8200 | 13.4062 | 1 | 900 | 36 | -2704.1050 | 260.0312 |
| 700 | 10 | 170 | 176 | 175 | 8200 | 16.0117 | 1 | 950 | 36 | -2704.2271 | 260.0312 |
| 720 | 10 | 172 | 175 | 174 | 8200 | 16.8333 | 1 | 980 | 36 | -2704.3054 | 260.0312 |
| 200 | 40 | 30 | 41 | not in window | | | | | | | |
| 400 | 40 | 35 | 46 | 94 | 24584 | 12.0000 | 0 | 0 | 32 | -2704.1340 | 242.0312 |
| 480 | 40 | 37 | 48 | 75 | 24584 | 12.0000 | 0 | 0 | 32 | -2704.1069 | 242.0312 |
| 560 | 40 | 39 | 50 | 59 | 24584 | 12.0000 | 0 | 200 | 32 | -2704.0505 | 242.0312 |
| 640 | 40 | 41 | 43 | 42 | 8200 | 16.3560 | 1 | 960 | 36 | -2704.1841 | 260.0312 |
| 680 | 40 | 42 | 43 | 42 | 8200 | 17.0000 | 1 | 1000 | 36 | -2705.5176 | 260.0312 |
| none | 10 | | | 174 | | | | | | -2704.6052 | |
| none | 40 | | | 42 | | | | | | -2706.3176 | |

Note: the FL_DUCKING row in the 680/700/720 (10 ms) and 640/680 (40 ms) rows is the first row with flag 16384 in the window; for those cells the walker is airborne first (flags 8200 has no 512), so the duck finishes one command after leaving the ground (second table). Press-to-FL_DUCKING on the ground is about 0.41 s. Cells marked "not in window" stay on the plateau for the whole 3.0 s walk.

## Findings
- MEASURED: flDuckTime starts at 1000 ms. FL_DUCKING (16384) sets about 0.41 s after the press while on the ground.
- MEASURED: after the press the walk speed is capped at about 4.16 u/s. With edge friction the walker creeps off the lip long after the duck completes.
- MEASURED: the lip is at y=37. Last grounded origin x about -2703.6 (docs/plateau-lip-walkoff.md); first airborne x is -2704.0 to -2706.3 across cells.
- MEASURED: the ducked hull drops the origin by 18 (z 242.0312, maxs 32). Leaving the ground mid-transition keeps the standing origin z 260.0312 with maxs 36 and bInDuck=1.
- MEASURED: at 40 ms, P=640 and 680 leave inside the transition; at 10 ms, P=680, 700, 720 do. Other cells complete the duck on the plateau.
- Not claimed: no tolerance, bar, or sim comparison is set here. Parity owns ledger rows.

## Mid-transition cells: first airborne row vs FL_DUCKING row (MEASURED, n=2, r1 = r2)
| msec | P ms | first airborne row | FL_DUCKING row | difference (rows) |
|---|---|---|---|---|
| 10 | 680 | 178 | 179 | 1 |
| 10 | 700 | 175 | 176 | 1 |
| 10 | 720 | 174 | 175 | 1 |
| 40 | 640 | 42 | 43 | 1 |
| 40 | 680 | 42 | 43 | 1 |

In all five cells FL_DUCKING appears exactly one command after the first airborne row. On the first airborne row the state is still bInDuck=1, hull maxs 36, origin z 260.0312. On the FL_DUCKING row origin z is 242.0312 (hull maxs 32).
