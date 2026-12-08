# head_flinch (seq 100) pose, head/chest flinch bursts, flinch time law at 10/40/50 ms (rig, aim_duztec)

Rig: ReGameDLL source build, cs.so md5 6491ecaf58b1e53d679d5a1a0d6349f5 (= d16f749d plus: DUZ_FRAMELOG now logs only the ticks after the victim leaves seq 19 (12 ticks window; `all` = old behavior), DUZ_RAYSCAN optional z loop, bone probe also dumps seq 100). Patch: ../rig-duel.patch.txt. Labels: MEASURED unless stated.

## 1. head_flinch (seq 100)
- Model urban.mdl md5 44718fbdd2dba087a15c2270ba1ea8be. seq 100 = head_flinch, fps 30, flags 0 (not looping), numframes 2; seq 99 = gut_flinch same. Source: player.cpp SetAnimation ACT_FLINCH/ACT_LARGE_FLINCH picks head_flinch for HITGROUP_HEAD and HITGROUP_CHEST, gut_flinch for other groups, 0 for shield, random of the two for generic (VERIFIED from source and from the logs: every hg1 and hg2 hit below shows seq 100).
- Grid export (same layout as flinch-grid): head-flinch-grid.ts.txt = `python3 tools/mdl/live_pose.py urban.mdl --grid-ts --seq head_flinch --const HEAD_FLINCH_GRID` (9 blends, frame 0; not checked against the origins here).
- Bone origins (bones-seq19-99-100.txt, DUZBONE2, 53 bones, 4 decimals; victim at the duel pose gaityaw 127.44363, blend 53/127): seq 100 at frames 0, 20, 40, 60, 76.875. Seq 100 frame 0 vs seq 19: max 15.1374 u; vs seq 99 frame 0: max 15.3189 u. Seq 100 frames 20/40/60/76.875 are identical to frame 0 (diff 0.0000), so the frame value does not matter for the port. The seq 19 and 99 blocks are repeated from the seq99-pose fixture. 3x4 matrices: not available (see seq99-pose README).

## 2. Time law (DUZVF lines, per victim tick; grid time = 200 + cumulative msec)
- Hit tick (ent 1 runs first in the engine frame): the victim logs seq 100 frame 0 at the same grid time; the trace of that shot saw seq 19. Hit 2 at +10 ms is traced against seq 100 frame 0 (DUZPOSE victim seq=100 frame=0.0000); hit 3 at +20 ms against seq 100 frame 76.875. A later hit does NOT restart the flinch: ticks T, T+10, T+20 ... continue the same animation (frames 0, 0, 76.875, 153.6, 230.4, 255 from the first hit; reset at T+60).
- 10 ms cells: seq flinch for 6 ticks (T to T+50 ms), seq 19 again at T+60 ms. Frame per tick 0, 0, 76.8, 153.6, 230.4, 255 (real-time dt, nominal step 76.5).
- 40 ms cells (v40-s1, hit at t=201.00, 203.80 etc.): seq 99 at T, T+40 (frame 0, 0), T+80 (frame 255), seq 19 at T+120. 3 command ticks. 50 ms cell (v50-s0): see its events-raw. Rule that fits all: the frame stays 0 for the hit tick and the next tick, then advances by min(255, 255*30*dt) per tick (dt = the tick length), the tick after frame 255 is reached resets to seq 19. At 10 ms that is 6 ticks, at 40 ms 3 ticks. INFERRED from these logs (n=3 cells), not from the source.
- v40-s1 and v50-s0 out1/out2 are byte-identical to the h40-s1-r1 and h50-s0-r1 cells in p1-glock-v2 (cmp), so the VF logging is neutral. Their events-raw files keep eng= and frame= (real-time driven, not repeatable); the plain events files drop them.

## 3. Head and chest flinch bursts (fl-* cells)
Setup: shooter ent 1 glock18, burst mode toggled once (IN_ATTACK2 row at 0.6 s), shooter at x -2129.99 (200 u from the victim, same y -987.99, so no strafe offset), victim ent 2 usp, hp 9999, yaw 180, standing, idle, 10 ms rows (gen-fl.py, 24 cycles of one attack row + 80 release rows, alternating HEAD and CHEST aim). Aim targets at the victim plane x=-1930 (offset from victim centre y, absolute z, from the DUZ_RAYSCAN map at victim seq 19): HEAD (6,-4), CHEST (-2.5,-7). The first burst shot (spread 0.03) shifts off the aim by a per-seed constant, calibrated from a run and compensated (cal.sh, pts.py): seed 1 shift 0,0 (none needed, hits hg1/hg2 as is), seed 0 (+2.89,-3.35), seed 12345 (-1.34,-3.34). Verified: shot 1 lands exactly at the target (y 5.99..6.00, z -4.00; y -2.50, z -7.00) for all seeds.
Armor states (victim, manifest): `a0` = DUZ_ARMOR2=0, no helmet; `a100` = DUZ_ARMOR2=100 with helmet (DUZ_HELMET2=1, ARMOR_VESTHELM). Armor does not change geometry; DUZDMG lines carry the damage (e.g. a100 seed 1 head 88, chest 22).
| cell | runs | shot-1 groups | all hits |
|---|---|---|---|
| fl-s1-a0, fl-s1-a100 | 1 each | 12 bursts: head cycles hg1, chest cycles hg2 | hg1 x10, hg2 x8 (shots 2/3 of both cycle types miss) |
| fl-s0-a0, fl-s0-a100 | s0-a0 n=2 | head hg1, chest hg2 | hg1 x10, hg2 x24 (head cycle: shot 2/3 miss; chest cycle: all 3 hit hg2) |
| fl-s12345-a0, fl-s12345-a100 | 1 each | same | hg1 x10, hg2 x24 |
Seed 1 cells were run without shift compensation (first shot already on target).
After a head or chest hit the victim sequence is 100 for all 18/34 hits; shot 2/3 at +10/+20 ms on head cycles miss because the flinch pose moves the head box (idle-pose head target at (6,-4) plus spread lands at y about 8, z about -6.2: no hit under seq 100 frame 0 and 76.9). On chest cycles the second and third shots hit hg2 under seq 100 (seed 0/12345). One earlier uncompensated seed-0 run showed a second burst shot hitting hg1 at y 2.31, z -12.58 (the head box moved down under the flinch pose); not committed.
Repeat: fl-s0-a0 r1 and r2 (r2 files `fl-s0-a0-r2.*`): out1 identical, events identical after dropping eng=/frame=, out2 identical on the common rows; r2 has 6 more rows because the idle target file ends by wall clock (SECS 28), not by content. Other cells n=1.
Row counts: in1 2077 rows, out1 2077 data rows (header + 2077 lines); out2 (idle target) 2117 data rows in r1, cut by the run end.
Not done: m4a1/awp large flinch, weapon duels.
