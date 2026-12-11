# P1 glock18 v2 capture

Rig md5: files `m40-*` and `m50-*` were captured with 9fae18bda269e26fa6a452a47549c26c (older build, see below). Files `f10-*` (10 ms) and `f40-s1-*` were captured with the FINAL build ccc2fe2224fcc95653cd5d499e72891e, which is what ../rig-duel.patch.txt contains (adds DUZPM log, DUZKICK draw pin, frame-counted setup settle).

Same setup as ../p1-glock (ent 1 T glock18 hp 100 at -2499.99,-987.99,-27.9688 yaw 0; ent 2 CT usp hp 9999 idle 570 u away). Script `gen.py.txt SEED MSEC` (MSEC 10: every 40 ms-authored row repeated 4 times with the same buttons/view/movement, 2684 rows; MSEC 40/50: 671 rows) = v1 plus: forward walk fwd 400 with taps, one duck-jump (btn 6), yaw 37 / pitch -12 taps, pitch +25 taps. Every row sets absolute pitch/yaw. 671 rows. Segment start rows: `segments.txt`. Target idle script: `target.m40.in2.csv` / `target.m50.in2.csv` (only the first N rows are consumed; the rest idle).

Files per run `m<MSEC>-s<SEED>-r<N>`: `.in1.csv`, `.out1.csv` (shooter), `.out2.csv` (target), `.events.txt` (DUZFB/DUZDMG/DUZKILL). `md5sums.txt` has the md5 of every file. Formats: ../README.md.

## Repeats (MEASURED, byte diff of the committed files)

| cell                                    | runs | out1      | out2          | events    |
| --------------------------------------- | ---- | --------- | ------------- | --------- |
| 40 ms seed 0                            | 3    | identical | identical     | identical |
| 40 ms seed 1                            | 3    | identical | NOT identical | identical |
| 40 ms seed 12345                        | 3    | identical | identical     | identical |
| 50 ms seed 0                            | 2    | identical | identical     | identical |
| 10 ms seed 0 (PRIMARY cell for weapons) | 2    | identical | identical     | identical |

Seed 1 target diff: only column punchx, 6 rows from row 362 (victim view punch after a hit), values -11.4400 / -11.3626 / -11.3638 in runs 1/2/3. Position, health, armor, flags, clip and all events are identical in the 3 runs. Cause NOT yet traced. Do not treat victim punch as repeatable until traced. Shooter punch, acc, clip, shots, nextprimary, nextattack, DUZFB x,y and dir are identical in every repeat above.

No bounds derived. No sim comparison. No ledger rows.

## Final-build changes (why there are two builds)

1. Victim punch z RNG (found): the head-hit kick in player.cpp sets punchangle.z = damage * RANDOM_FLOAT(-1,1), clamped to +-9. RANDOM_FLOAT is the engine RNG, unseeded and different per run. PM_DropPunchAngle normalizes the whole punch vector, so z changes the decay of x too. That is the run-varying term in the seed 1 victim punchx. Rig fix (DUZ_DUEL only): the draw is `UTIL_SharedRandomFloat(0xD0000 + k, -1, 1)` for the k-th kick since server start, and each kick logs `DUZKICK t victim draw`. Sims must use the logged draw (clamp +-9 after multiplying by the pre-clamp damage).
2. Setup settle: the 30 frames between setup and DUZSTART were counted in engine time, and engine frames are 0.0100-0.0108 s, so the frame count (and weapon deploy timers at row 0) varied by one frame between runs (seen once: nextprimary row 0 -0.34 vs -0.33). Now counted in frames.
3. Shared pmove frametime (found, MEASURED log): PM_CheckParameters calls PM_DropPunchAngle before PM_PlayerMove sets pmove->frametime = msec*0.001, so the decay step uses the previous pmove call's frametime, from whichever player ran it. In the logged hit frame it was 0.040000 (equal msec), so it did not cause the variation here. A fixture with different msec per client is needed to pin the sim to this (P5).

## Repeats on the final build (MEASURED, byte diff)

| cell                                                | runs | out1      | out2      | events    |
| --------------------------------------------------- | ---- | --------- | --------- | --------- |
| 10 ms seed 0                                        | 2    | identical | identical | identical |
| 10 ms seed 1                                        | 2    | identical | identical | identical |
| 10 ms seed 12345                                    | 2    | identical | identical | identical |
| 40 ms seed 1 (`f40-s1-*`, 1 shot of draw pin check) | 2    | identical | identical | identical |

Quarantine status: the quarantined punchx (seed 1, `m40-s1-r*.out2.csv`, 6 rows from the hit row 361) is explained by item 1. The m40 files stay as captured (old build, run-varying draw). Use `f40-s1-r*` for seed 1 at 40 ms. m40 seeds 0/12345 and m50 are identical across their repeats but were not re-captured on the final build; their start state may differ from the final build by up to one engine frame in setup (item 2). Re-capture at 40/50 ms on the final build is pending.

DUZFB counts per cell: 60 at 40 ms and 10 ms (seed 0), 63 at 50 ms. Expected cycle-vs-frame-grid effect (judge note), not a defect; not analysed here.

## Row counts and stop reason (MEASURED)

Each scripted client writes one row per input line and stops writing when its input CSV ends (EOF); after that the rig still runs zero commands for the client but writes no rows. The idle target file the run consumed has N+300 lines (N = shooter script length): 971 lines at 40/50 ms (shooter 671), 2984 lines at 10 ms (shooter 2684). So at 10 ms ent2 writes 2984 rows, ent1 2684. An earlier version of `target.m10.in2.csv` in this dir had 3000 lines; it is corrected to the 2984 lines the runs actually used. `manifest.json` lists rows written per run.

## Flinch (punch) rules seen in the data (source: player.cpp TraceAttack, MEASURED against the CSV)

- hit group 1 (head): x = damage*-0.5 clamp -12 and z = damage*draw clamp +-9 (draw logged as DUZKICK). Seeds 0 and 12345 have no head hits; seed 1 has 2.
- hit group 2 (chest) and 3 (stomach, damage x1.25): x = damage*-0.1 clamp -4, only with no armor. Seed 0 chest hits at t=205.2/205.4/205.6 give punchx -1.8 on the hit row, -1.6910 after the first decay (row 520), -1.59 at row 560 (hit group 2, dmg 17, not 4).
- hit groups 4/5 (arms) and 6/7 (legs): no punch is written (arm: only the bleed flag with armor; leg: damage x0.75). That is why s12345 rows 1075-1077 (t=210.76/.77/.78, hit group 4) keep punchx 0. There is no time guard on back-to-back hits.
- Explained by DUZHITF (pose-build captures below): on those three arm hits the first shot was semi-auto (rm 0.75, 18) and shots 2 and 3 were burst (rm 0.90, 22.2186 -> 22). The earlier "same logged dist 570" was a rounded print; the unrounded dists are 553.63190 (first) and 559.727 (burst shots).

## Engine RANDOM_FLOAT sample (../kick-draws-engine-RANDOM_FLOAT.csv)

3000 real engine RANDOM_FLOAT(-1,1) draws, 3 server starts x 1000, from the sampler build md5 c5df989f2e30084f61cba9848d3760f8 (not used for any fixture). Per start KS D 0.0212 / 0.0238 / 0.0232 (crit 0.0429), chi2 (19 df) 33.6 / 26.3 / 20.6 (crit 30.14). One start is above the 5% chi2 critical value; with 3 tests that happens about 14% of the time, so it is expected. Pooled KS D 0.0139 (crit 0.0248), chi2 28.3 (crit 30.14).

## Pose/hit logging build (files `h10-*`, `h40-*`, `h50-*`; rig cs.so md5 d78076de69c3c112d3a8818b6e671733)

Logging only (CSVs are byte-identical to the earlier builds for the same cell: 10 ms out1 7607ba0b / 0cb4daff / 21375fb4 and out2 7f2b942b / ca8d30c2 / 190cac09 for seeds 0/1/12345; 40 ms out1 c720a8b8 / a4f6eefa / d74efbfe, out2 ee5201b6 / 92bbdc0f / a0a5ae42; 50 ms seed 0 out1 95523931, out2 7ef01f9b). Only run r1 of each cell is committed; `md5sums-pose-build.txt` lists both runs (r1, r2) for every file, and r2 matched r1 for out1, out2 and events in every cell (n=2).
New event lines (events files):

- `DUZHITF t att vic hg base dmgpre rm dist frac flDistance dmgpost pen src end`: one per hit on ent 1/2 in FireBullets3. dist = tr.flFraction*flDistance, unrounded (this, not the origin distance, is the range-modifier basis). dmgpost = int(dmgpre * rm^(dist/500)), truncated toward zero, then the hit group multiplier in TraceAttack.
- `DUZDMG ... odist=` unrounded origin-to-origin distance appended.
- `DUZPOSE t victim|shooter ent gaityaw yawmod blend0 blend1 seq gaitseq ang org` at every hit (the `frame=` field is dropped from committed events because it is a real-time animation counter that differs between runs).
- `DUZPOSE0 ent ...` once per client at DUZSTART: pose plus `preteleport_org`, `prevgaitorigin_at_setup`, `prevgaitorigin_now`, `gaitmovement`.
  Findings from them (MEASURED): glock18 burst uses range modifier 0.90, semi-auto 0.75 (s12345 t=210.76 rm 0.75 dmg 18; t=210.77/.78 rm 0.90 dmg 22). The s0 row 560 knife edge: dist 571.53992 gives 17.9939 -> 17 (edge at 570.9498). Start pose: victim (ent 2) gaityaw 127.44363, blend0 53, blend1 127, yawmod 0; shooter (ent 1) gaityaw -353.69580, blend0 136, blend1 127. After the first hit the victim sequence changes from 19 (idle) to 99 (flinch) with frame 0, so later hits in a burst are traced against the flinch pose.

Supersession: the m40-s0, m40-s1, m40-s12345 and m50-s0 captures from before the pose build are SUPERSEDED by the h40-s0/s1/s12345 and h50-s0 cells (same seeds and msec, build d78076de). Seed 12345 at 50 ms has no cell yet: pending.
