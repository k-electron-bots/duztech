# P1 glock18 v2 capture

Rig md5: files `m40-*` and `m50-*` were captured with 9fae18bda269e26fa6a452a47549c26c (older build, see below). Files `f10-*` (10 ms) and `f40-s1-*` were captured with the FINAL build ccc2fe2224fcc95653cd5d499e72891e, which is what ../rig-duel.patch.txt contains (adds DUZPM log, DUZKICK draw pin, frame-counted setup settle).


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

## Final-build changes (why there are two builds)
1. Victim punch z RNG (found): the head-hit kick in player.cpp sets punchangle.z = damage * RANDOM_FLOAT(-1,1), clamped to +-9. RANDOM_FLOAT is the engine RNG, unseeded and different per run. PM_DropPunchAngle normalizes the whole punch vector, so z changes the decay of x too. That is the run-varying term in the seed 1 victim punchx. Rig fix (DUZ_DUEL only): the draw is `UTIL_SharedRandomFloat(0xD0000 + k, -1, 1)` for the k-th kick since server start, and each kick logs `DUZKICK t victim draw`. Sims must use the logged draw (clamp +-9 after multiplying by the pre-clamp damage).
2. Setup settle: the 30 frames between setup and DUZSTART were counted in engine time, and engine frames are 0.0100-0.0108 s, so the frame count (and weapon deploy timers at row 0) varied by one frame between runs (seen once: nextprimary row 0 -0.34 vs -0.33). Now counted in frames.
3. Shared pmove frametime (found, MEASURED log): PM_CheckParameters calls PM_DropPunchAngle before PM_PlayerMove sets pmove->frametime = msec*0.001, so the decay step uses the previous pmove call's frametime, from whichever player ran it. In the logged hit frame it was 0.040000 (equal msec), so it did not cause the variation here. A fixture with different msec per client is needed to pin the sim to this (P5).

## Repeats on the final build (MEASURED, byte diff)
| cell | runs | out1 | out2 | events |
|---|---|---|---|---|
| 10 ms seed 0 | 2 | identical | identical | identical |
| 10 ms seed 1 | 2 | identical | identical | identical |
| 10 ms seed 12345 | 2 | identical | identical | identical |
| 40 ms seed 1 (`f40-s1-*`, 1 shot of draw pin check) | 2 | identical | identical | identical |

Quarantine status: the quarantined punchx (seed 1, `m40-s1-r*.out2.csv`, 6 rows from the hit row 361) is explained by item 1. The m40 files stay as captured (old build, run-varying draw). Use `f40-s1-r*` for seed 1 at 40 ms. m40 seeds 0/12345 and m50 are identical across their repeats but were not re-captured on the final build; their start state may differ from the final build by up to one engine frame in setup (item 2). Re-capture at 40/50 ms on the final build is pending.

DUZFB counts per cell: 60 at 40 ms and 10 ms (seed 0), 63 at 50 ms. Expected cycle-vs-frame-grid effect (judge note), not a defect; not analysed here.
