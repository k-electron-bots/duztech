# Seq 99 (gut_flinch) pose and ray scan at s1 row 1492 (rig, aim_duztec)

Rig: ReGameDLL source build, cs.so md5 172ed658ca5836dcf47c3185f92f6a81 (= d78076de logging build plus env-gated DUZ_BONEPROBE, DUZ_FRAMELOG, DUZ_RAYSCAN; patch in ../rig-duel.patch.txt). Victim = ent 2 (usp, yaw 180, origin -1929.99,-987.99,-27.9688), frozen at the duel start pose: gaityaw 127.44363, blend0 53, blend1 127, gaitseq 1, controllers 0.

## 1. Bone origins (bones-seq19-seq99.txt)
- DUZSEQ: seq 19 = ref_aim_onehanded, fps 30, flags 1 (looping), numframes 2. seq 99 = gut_flinch, fps 30, flags 0 (not looping), numframes 2.
- DUZBONEHDR2 + 53 DUZBONE2 lines (origin x y z, 4 decimals) for: seq 19 frame 0 (control), seq 99 frames 0, 20, 40, 60, 76.875. Method: at DUZSTART the rig sets pev->sequence and pev->frame on the victim and calls GET_BONE_POSITION, then restores. MEASURED.
- Repeat (n=2: a 10 ms run and a 40 ms run, seed 1): the dump is identical (md5 of the lines without animtime equal).
- seq 99 vs seq 19 at frame 0: max bone origin difference 17.5275 u. Within seq 99, frame 20/40/60/76.875 differ from frame 0 by at most 0.0008/0.0015/0.0022/0.0029 u (the pev->frame is normalised 0..255 over numframes-1 = 1 step, so the pose is nearly static).
- NOT AVAILABLE: bone 3x4 matrices. The only game-DLL API is GET_BONE_POSITION; its angles output is 0.0000 on every bone (same as the earlier live-pose-onehanded fixtures), and the engine's bonetransform is not exposed to the game DLL without patching the engine (out of scope). The sims lane has to use the origins, or derive rotations from the studio data.

## 2. Time law for seq 99 (seq99-frame-per-tick.txt, DUZVF per server tick as the rig left it, grid time = 200 + cumulative msec)
- Hit tick (grid t): the trace sees seq 19. TraceAttack sets seq 99 and frame 0 in the same tick.
- Tick +1 (+10 ms): seq 99 frame 0.0000 (DUZPOSE at the second burst hit logs seq 99, frame 0 for the trace). Tick +2: frame about 76.76. Tick +3: 153.63. Tick +4: 230.39. Tick +5: 255 (clamped). Tick +6: seq back to 19, frame 0. So the flinch pose is held for 6 ticks (60 ms at 10 ms steps).
- Nominal step per 10 ms tick = 255 * fps * dt / (numframes-1) = 76.5; the rig's value (76.7578) is real-time driven (engine dt 0.0100 to 0.0108) and not repeatable. Nominal is 76.5 and the rig's real-time value is 76.76 to 76.875. The frame value does not matter for the port: the pose is nearly static (at most 0.003 u across all frames), so any frame in 0..255 gives the same bones. The 76.875 requested by the sims lane is the same quantity at dt 0.01005; the dump above includes it.
- Hit 2 (+10 ms, burst): traced against seq 99 frame 0. Hit 3 (+20 ms): seq 99, frame about 76.8 per DUZVF (DUZPOSE logs seq 99). See ../p1-glock-v2 DUZPOSE lines t=210.77 / 210.78 (seq 99).

## 3. Ray scan at s1 row 1492 (t=214.92), rayscan-s1-row1492-r1/r2.txt (n=2, identical after dropping the frame= field)
Rig ray (DUZHITF in p1-glock-v2/h10-s1): src -2499.9900,-991.8438,-10.9688, hg5 end -1930.8259,-977.6533,-9.2224 (dir 1.0000000,0.0249322,0.0030683, victim seq 19 blend0 53).
Scan: aim from src at the point (x -1930.8259, y = victim centre y -987.99 + off, z -9.2224), trace 8192 u with dont_ignore_monsters (same call as FireBullets3), hit group and end recorded per offset (step 0.005, off 9.400 to 10.450; coarse step 0.05 for 9.0 to 11.0 in rayscan-s1-row1492-coarse-40ms.txt).
| off (y from centre) | result | end |
|---|---|---|
| 9.000 to 9.520 | hg5 right arm | x -1953.04, y about -979.0 to -979.5 |
| 9.525 to 10.305 | hg1 head | x -1941.01 to -1941.09 (e.g. off 10.300 end -1941.0853,-977.9451,-9.2539) |
| 10.310 to 10.355 | hg5 right arm | x -1930.82 (off 10.350 end -1930.8234,-977.6400,-9.2224) |
| 10.360 to 10.450 and up | miss (hit 0), then at off >= 10.80 hits world | -912.03 |
The rig's original ray (off 10.3367) falls in the hg5 sliver, 0.026 u past the head edge in y (edge between off 10.305 and 10.310). The sim's head end (-1941.151,-977.911) matches the rig's head-hit end at off 10.30 to within 0.07 u in x and 0.03 in y.
Labels: MEASURED for all numbers; the box edges are bracketed by the scan step (0.005 u), not derived.
The box edge is bracketed by the 0.005 step of the scan (head/arm edge between off 10.305 and 10.310, head/arm lower edge between 9.520 and 9.525, miss edge between 10.355 and 10.360). It is not derived from the model hitboxes.

## 4. gut_flinch (seq 99) local pos/angle export (flinch-grid.ts.txt)
Command (unchanged exporter, tools/mdl/live_pose.py): `python3 tools/mdl/live_pose.py urban.mdl --grid-ts --seq gut_flinch --const FLINCH_GRID > flinch-grid.ts.txt`. Model: cstrike/models/player/urban/urban.mdl md5 44718fbdd2dba087a15c2270ba1ea8be (rig hlds copy). Same layout as the seq 19 export: parent[], names[], 9 blend cells x 53 bones x [x,y,z,ang0,ang1,ang2] at FRAME 0, gait idle1 locals, gaits 1..9, hitboxes. Checked in the model header: seq 99 has 9 blends, blendtype yaw (-90..90), same as seq 19, so the 9-cell reading is valid. numframes 2, so the exporter emits frame 0 only (no animated block); frame 1 differs by at most 0.003 u in the bone origins (section 1). The gait/hitbox parts are identical to the seq 19 export. Not checked here: that this export reproduces the 53 bone origins in section 1 (that is the sims lane's derivation).
## 5. sv_clienttrace
DUZSTART now prints `sv_clienttrace=` (CVAR_GET_FLOAT). Measured on this rig: 1.0000 (duzstart-sv_clienttrace.txt; the rig sets no cfg override, so this is the HLDS default). Rig cs.so md5 d16f749d6d07bf0bce8749f9ff3bcc93 (previous 172ed658 plus this print only; bone dump md5 unchanged).
