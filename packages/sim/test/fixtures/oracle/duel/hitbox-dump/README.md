# hitbox-dump: live trace-hitbox dumps, standing and ducked, both duel models (cs.so 9b4e58f780bc38c60620dda47c3297b1)

Requested by the sims lane for cv-awp-s1 (sim ducked hitboxes were standing boxes z-scaled; rig hits crouched head hg1 dmg 456 at row 171). Bars a priori (judge): per-hitbox model-space min/max; standing AND ducked poses; both player models the duel uses; the fully-ducked frame AND the duck-transition frames; distinct from the PM collision hull (ledger row 1.325); sv_clienttrace stays 1.0.

Recaptured 2026-12-07 on cs.so 9b4e58f780bc38c60620dda47c3297b1 (DUZHBHDR v2, judge spec): DUZHBHDR gains ctrl (pev->controller[0..3]), blend (pev->blending[0..1]), gaitseq (pev->gaitsequence), gaityaw (CBasePlayer::m_flGaityaw). Fields are appended at the end of the line; the old field order is unchanged. All hb-* cells re-run with identical streams; the duck-transition frames (rows 91-95: 0.0, 76.7578, 153.5156, 230.3906, 51.1484), the settled row-150 head bone matrix, and every out1/out2 csv are byte-identical to the previous capture (cs.so d4834dfb); DUZHBHDR frame= on standing rows still jitters within +/-0.05 (aim-blend frame) and does not affect the bone matrices at print precision.

bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Victim idle, usp, at -1929.99,-987.99,-27.9688 facing yaw 180; IN_DUCK pressed at stream row 50 (10 ms rows) and held. Streams: gen-hb.py.txt (hb.in1.csv idle shooter, hb.in2.csv ducking victim). Runs: run-hb.sh.txt. NOTE for reruns: run-duel.sh cd's into the hlds dir, so DUZ_IN1/DUZ_IN2 must be absolute paths.

## Line formats
- DUZMODELS: player models of ent 1 / ent 2 this boot.
- DUZHBHDR (v2): row, model, sequence + label, frame, flags, bInDuck, flDuckTime, origin, angles, PM hull mins/maxs, view_ofs.z, sv_clienttrace, numbones, numhitboxes, controller[0..3], blending[0..1], gaitsequence, gaityaw. The hull fields are the PM collision hull (context for row 1.325), NOT the trace hitboxes.
- DUZHBDEF: per hitbox: index, bone, hit group, model-space bbmin/bbmax straight from the studio header (mstudiobbox_t). Static per model; dumped per row for self-containment.
- DUZHBB: per bone: origin + angles from GET_BONE_POSITION. MEASURED: angles are all 0.00000 server-side on this engine; rotation is NOT available from this API. Use DUZHBM.
- DUZHBM: per bone: the 3x4 bone matrix (row-major rotation + world translation), produced by driving the engine's own SV_StudioSetupBones (animation.cpp) with the victim's live pev state (frame, sequence, angles, origin, controller, blending). This is the same function the engine calls for hitbox traces; world hitbox = DUZHBM[bone] * DUZHBDEF box. Rig-only refactor: body split as SV_StudioSetupBonesHdr so the rig passes the already-resolved header; the engine-facing path is unchanged. Cross-check: DUZHBM translation column equals DUZHBB origin on every bone at print precision.

## Cells
- hb-a1, hb-a2: victim CT = models/player/urban/urban.mdl, dump rows 10 (standing), 50 (press), 60/70/80/90 (+100..+400 ms), 100 (+500 ms), 150 (+1 s). n=2.
- hb-a3: same, rows 91-95 (the flip boundary and crouch intro).
- hb-b1, hb-b2: victim T = models/player/terror/terror.mdl (DUZ_FIRST=ct DUZ_SECOND=t), same rows as a1/a2. n=2.
- hb-b3: same, rows 91-95.
- cvhb-s1-r1, cvhb-s1-r2: live-hit-tick capture for cv-awp-s1 (judge spec b). The cv-awp-s1 stream rerun (shooter awp scope 1 at -2129.99, aim z -25, victim holds IN_DUCK from row 0, seed 1, 10 ms rows) with DUZ_HBDUMP=170: victim row 170 is t=201.7100, the tick DUZFB fired. Captures the exact pose the live trace resolved. n=2.

## Findings (all MEASURED on these files)
- Duel models are deterministic across 5 boots: ent 1 terror, ent 2 urban (skin path: rig BotProfile.db profiles all Skin=0, so slot 6 fallback; the model pick is repeatable on this rig [INFERRED: engine RNG draws the same first values each boot]).
- All 21 DUZHBDEF defs are byte-identical between urban and terror. Bone transforms differ (e.g. head bone b=7 at row 150: a1 vs b1 DUZHBM).
- Duck transition: the standing pose (seq 19 ref_aim_onehanded) is held UNCHANGED from the press through +400 ms (rows 50-90; only view_ofs drops, 17 -> -6; hull unchanged; flDuckTime 1000 -> 600; bInDuck=1). There is no pose interpolation during those 400 ms.
- The flip is at +410 ms (row 91): sequence steps to 16 crouch_aim_onehanded frame 0, FL_DUCKING set (flags 8712 -> 25096), hull steps to mins -18 / maxs 32, flDuckTime 590. The crouch intro then animates: rows 91-95 frames 0.0, 76.7578, 153.5156, 230.3906, 51.1484 (wraps); settled by +500 ms (row 100 frame 179.1719, identical at row 150). Identical timing on both models.
- Origin z steps DOWN 18 at the flip (rows 91, 100, 150: org z -45.9688 vs standing -27.9688), on the same command as the hull swap; feet stay planted (standing bottom -27.9688 - 36 = -63.9688 = ducked bottom -45.9688 - 18). The crouch pose raises the head bone about +3.1 relative to the origin (head bone b=7 height over origin: standing 17.46, ducked 20.58), so the net head world drop is about 14.88, not 18 (head bone world z: standing -10.50784, fully ducked -25.38456, urban). Head box def (both models): h=11, bone 7, group 1, bbmin -0.33,-4.50,-2.50 bbmax 8.00,4.50,2.50.
- n=2 repeatability VERIFIED: hb-a1 vs hb-a2 and hb-b1 vs hb-b2 are byte-identical on every DUZHBDEF/DUZHBB/DUZHBM line. DUZHBHDR frame= jitters within +/-0.05 on standing rows between replicates (aim-blend frame); the bone matrices are unaffected at 1e-6 print precision.
- sv_clienttrace = 1.0000 on every header.

## New DUZHBHDR v2 fields (MEASURED, all cells)
- controller[0..3] = 0,0,0,0 on every dumped row, both models, standing and ducked.
- blending = 53,127 on every dumped row (both models, standing and ducked; urban and terror alike).
- gaitsequence = 1 while the standing sequence 19 is active (rows 10-90) and 2 once the crouch sequence 16 is active (rows 91-150). gaityaw = 127.4436 constant on every row (matches the DUZPOSE value at the cv-awp-s1 hit tick, 127.44363).

## Live-hit-tick capture (cvhb-s1, judge spec b/c)
- Victim row 170 (t=201.7100) DUZHBHDR: seq 16, frame 179.1484, blend 53,127, gaitseq 2, gaityaw 127.4436, ctrl 0,0,0,0 — matches the DUZPOSE line printed inside the live hit exactly (a priori pose check PASS). n=2: r1 == r2 byte-identical on all DUZHB lines.
- The live DUZFB ray (src -2129.99,-987.99,-10.9688, dir 0.9974859,-0.0117099,-0.0698943) resolved hg1 at dist 192.70927 (DUZHITF, both shots).

## DUZ_PROBE: engine trace probe rays (cs.so ae8e7b1bf732c6ff887c2960b8886156, judge spec 2026-12-07)

Rig: DUZ_PROBE=file, one ray per line (`sx,sy,sz,dx,dy,dz`), DUZ_PROBEROW=N runs all rays at victim row N through the EXACT call the bullet path uses — `TRACE_LINE(src, src+dir*8192, dont_ignore_monsters(0), ENT(ent1), &tr)` (cbase.cpp:1372 → util.cpp:851) — printing DUZPRB row/line/src/dir/frac/hg/ent/end. Probe inputs: probes-ducked.txt (cvhb-s1 row-170 pose, DUZ_PROBEROW=170, idle shooter so the victim stays in seq 16), probes-standing.txt (hb-a1 row-10 pose, DUZ_PROBEROW=10). 235 rays each: line 0 = the exact cv-awp-s1 live ray; lines 1-121 = bone-space y-scan through head-box center (bmin.y-1.5 .. bmax.y+1.5, 0.1 steps); lines 122-202 = z-scan; lines 203-233 = 45-degree corner fan in the y-z plane around the (+y,+z) corner; line 234 = ray aimed at the shield-box center (bone 12, group 8). Analysis: probe-an.py.txt. n=2 byte-identical on all 235 lines for both poses (cvpb-s1-r1 == cvpb-s1-r2, stpb-r1 == stpb-r2).

### Results (MEASURED)
- (a) Bar PASS: line 0 reproduces the live hit EXACTLY — frac 0.0235241, hg 1, end -1937.7651,-990.2466,-24.4381, identical to DUZHITF. No hidden frame state; the engine trace is deterministic and reproducible through this call.
- (d) Shield ray: aimed straight at the shield-box center, the unshielded victim resolves hg 4 (ducked) / hg 2 (standing) — group 8 is never returned. The shield hitbox is excluded in the live path. VERIFIED.
- The effective trace volume of the head box is an AXIS-ALIGNED inflated box in DUZHBM bone space: every ray that hits hg1 through the +y face stops at y = 5.2334 (ducked) / 5.2543 (standing) — constant to 1e-4 across all entry z and x; likewise +z face at z = 3.2495 (ducked) / 3.2433 (standing). This includes center rays: the whole box reads as one inflated AABB.
- Per-face margins over the raw bbmax (svct = 1.0000): +y 0.7334 (ducked) / 0.7543 (standing); +z 0.7495 (ducked) / 0.7433 (standing). Margins are NOT 1.0, NOT equal across axes, and vary with the pose. -y, -z and x margins are NOT cleanly readable from this set (the scan rays are angled; near-edge rays graze adjacent faces) — perpendicular-axis rays would be the next probe.
- Corner profile (fan): entries sit on the +y face out to z ≈ 3.21-3.25 and on the +z face out to y ≈ 3.33 (s = +1.5 enters the +z face with y = 3.3256). The corner is SQUARE at (5.2334, 3.2495) ducked — inflated AABB, not a swept sphere (round) and not chamfered.
- Observed regularity (reported, not fitted): margin / column-sum(|R|) is 0.522 on all four measured margins across both poses (0.5216-0.5223). No rule asserted.
- Standing-pose note: the DUZHBHDR frame= counter at row 10 can alias wildly between boots (108.6299 vs 235.3291) while every DUZHBM matrix stays byte-identical — the aim-blend frame counter aliases, the pose does not jitter. This refines the earlier "+/-0.05 jitter" note: frame= on standing rows carries no pose information.

## sv_clienttrace shape probe (judge spec d) — svct-probe.py.txt
Ray of the live shot traced offline against the row-170 pose (DUZHBDEF + DUZHBM). Entry distances, first non-shield hitbox:
- point ray (inflate 0):          head h=11 at 194.96540
- inflate 0.5:                    head h=11 at 192.97409
- uniform inflate 1.0 (== swept AABB half-extent 1.0): head h=11 at 192.40678
- swept sphere radius 1.0:        head h=11 at 192.46164
Live: hg1 at 192.70927. NEITHER candidate interpretation reproduces the live distance within 1e-3 (closest: inflate 1.0 at 192.40678, off by 0.30249). Per the judge's spec, this is a "neither" result; probe-ray cells are needed to identify the rule.

Two hard constraints the rule must satisfy (MEASURED):
1. Hitbox h=20 (bone 12, group 8 — the shield hitbox; urban is a CT model) beats the head under EVERY interpretation (188.39521-190.06955) if it is traced. The live trace resolved hg1 with no shield equipped, so the shield hitbox is skipped/excluded in the live path.
2. The live end point (-1937.7651,-990.2466,-24.4381) in head-bone space is (2.23819, 5.23340, 2.77681): strictly OUTSIDE the raw box (bbmax y 4.5, z 2.5; excess y 0.73340, z 0.27681; distance to raw box 0.78390) but strictly INSIDE the inflate-1.0 box (faces at 5.5/3.5). The live hit does not lie on any tested primitive's entry surface. A uniform inflate of ~0.7334 would reproduce the distance (y-face governed) but matches neither 1.0, 0.5, nor the sphere.

# Round 2: perpendicular-axis probe, svct sweep, DUZHBT, %.9g re-dump (cs.so b73b28b7f428bdbf0e1f7147843076de)

bot_add creation, AI skipped under DUZ_DUEL, no bot AI. All boots: victim idle usp at -1929.99,-987.99,-27.9688 yaw 180, streams idle1.in1.csv (awp shooter) + duck.in2.csv (victim holds IN_DUCK from row 0) for ducked row 170, hb.in1/hb.in2 for standing row 10. Raw srv-log extracts only (DUZPRB/DUZPRBX/DUZHB*/DUZTBSEQ/DUZSTART with engine t= stripped); the out csv of these boots are not part of the claim.

## New / changed log lines
- DUZPRB v2: adds `ss=` (tr.fStartSolid) and `as=` (tr.fAllSolid) before `end=`. DUZPRBX: the same ray reversed from the far end (rfrac/rhg/rent/rend), exit information.
- DUZHBT row b m=: bone transforms recomputed with the engine trace-pose inputs (SV_StudioPlayerTracePose r_studio.cpp:761-779): controllers 0x7F, blending[1]=0, blending[0]=R_StudioPlayerBlend(pitch*3 clamped to the sequence blendstart/blendend, scaled 0..255), negated pitch. DUZTBSEQ: seq, blendstart, blendend, numbonecontrollers, pitch3, tblend0.
- DUZHB9HDR / DUZHBM9 / DUZHBB9: the DUZHBHDR frame, framerate, gaityaw, float angles/origin, every bone matrix and GET_BONE_POSITION origin/angles at %.9g (float32 round trip exact). Rows 10, 90-95, 100, 170 (hb9/).
- Rig-only env gate DUZ_SVCT_KEEP (multiplay_gamerules.cpp:2404): skips ReGameDLL's per-Think reset of sv_clienttrace to 1. Stock ReGameDLL ALWAYS forces sv_clienttrace=1 (CHalfLifeMultiplay::Think); `sv_clienttrace 0.5` from the console logs "= 0.5" then "= 1" in the same second. The sweep exists only to verify the formula's svct dependence; a stock server never traces at svct != 1.

## Findings (MEASURED)
1. Perpendicular-axis probe, bone-7 head box, rule margin_j = (svct/2)*colsum_j|R| + 0.03125 (judge, VERIFIED source + measurement), bar 5e-4. Rays start 3 u outside each face (bone space), travel along the face normal, 3x3 grid per face (+-1.5 u), clip end read back into bone space. n=2 boots per cell, DUZPRB byte-identical r1 == r2 in every cell. Clean = hg1, ss0. Predicted / measured min..max (n clean) max|err|:
   - ducked row 170, svct 1.0: +x 0.85356 / 0.85350..0.85358 (9) 5.8e-5; +y 0.73339 / 0.73342..0.73353 (4) 1.4e-4; -y 0.73339 / 0.73330..0.73344 (9) 9.0e-5; +z 0.74951 / 0.74943..0.74953 (9) 7.6e-5; -z 0.74951 / 0.74946..0.74955 (8) 4.9e-5.
   - standing row 10, svct 1.0: +x 0.86103 / 0.86098..0.86107 (9) 4.8e-5; +y 0.75429 / 0.75427..0.75437 (9) 8.0e-5; -y 0.75429 / 0.75417..0.75432 (9) 1.2e-4; +z 0.74327 / 0.74321..0.74332 (9) 5.9e-5; -z 0.74327 / 0.74327..0.74335 (8) 8.3e-5.
   - ducked svct 0.5: +x 0.44240 / 0.44239..0.44246; +y 0.38232 / 0.38232..0.38234; -y 0.38232 / 0.38223..0.38237; +z, -z 0.39038 / 0.39035..0.39041, 0.39035..0.39039. max|err| 9.1e-5.
   - ducked svct 2.0: +x 1.67586 / 1.67583..1.67593; +y 1.43554 / 1.43563 (n=1 clean ray); -y 1.43554 / 1.43541..1.43555; +z 1.46778 / 1.46774..1.46782; -z 1.46778 / 1.46772..1.46784. max|err| 1.3e-4.
   - ducked svct 0: all 54 rays hg=0 ent=2 ss=1, as=0 (plain AABB hull, no hitboxes). No margin read from these starts (inside the player's collision box).
   Scatter (~1e-4) is the print precision of the end point and the 7-digit direction, the same on every face.
2. -x face: NOT MEASURED. Every approach tried (bone +z, -z, +y, -y, 12 u out, 29 x steps of 0.002 around the predicted -1.18356) is resolved by the neighbouring chest (hg2) or arm (hg4/5) hitboxes first or starts inside them (nxsel-r1, nxd-r1). Prediction stays -0.33 - 0.85356 = -1.18356 (ducked), -1.19103 (standing). Not isolable with a bone-aligned ray from outside.
3. startsolid ruling confirmed. The first perpendicular set (probes-perp1-ducked-5u-DISCARDED.txt) had a generator bug: starts at face MINUS 5 u (inside the box). 37/37 register-only head lines (hg1, frac 1.0 or wall end) start inside the inflated head box in trace-pose bone space (ss=1 on all 54 lines). Register-without-clip is engine-faithful (starts inside a hitbox's inflated volume). Discarded set kept for the record (ppd1-*).
4. DUZHBT == DUZHBM for all 53 bones, rows 170 (seq 16 crouch_aim_onehanded) and 10 (seq 19 ref_aim_onehanded), max abs diff 0.000000 at 1e-6 print. numbonecontrollers=1, blendstart/blendend -90/+90, tblend0 = 127 (pev blending is 53 live). Aim-idle sequences only; no claim for gait poses. Recomputed from DUZHBT bone 7: head margins ducked 0.85355/0.73340/0.74951, standing 0.86103/0.75429/0.74327 (1e-4 match). Live entry 192.70928 vs measured 192.70927; bone-space y of live end = 5.2334 = 4.5 + 0.7334. Under the trace pose the DUZFB ray enters neither h=13 nor h=15 before the head (misses both).
5. %.9g re-dump (hb9/, rows 10,90-95,100,170): every DUZHBM9/DUZHBB9 line byte-identical between the two boots; DUZHB9HDR frame= differs on standing rows only (known aliasing of the standing frame counter; bone matrices identical).
## crouch_aim_rifle + crouch_aim_knife dumps (2026-12-08, cs.so eda30cec7d004d1b706294f4db4229aa)

Same recipe as the onehanded hb-a*/hb-b* cells (same streams hb.in1/hb.in2, same positions, same dump rows), victim weapon selects the pose class: hbr-* DUZ_GIVE2=weapon_m4a1, hbk-* DUZ_GIVE2=weapon_knife. Shooter stays usp idle. *-a* victim CT urban (default), *-b* victim T terror (DUZ_FIRST=ct DUZ_SECOND=t). Judge-frozen scope: crouch_aim_rifle and crouch_aim_knife, intro + settled, nothing else (no flinch dumps; the reference plays standing flinch sequences for ducked victims, covered by the standing grids). One boot emits DUZHBHDR v2 + DUZHBM/DUZHBB + DUZHB9HDR/DUZHBM9/DUZHBB9 (%.9g) + DUZTBSEQ/DUZHBT (trace-pose variant) together; the events files carry all variants. DUZ_VCSHOT was NOT set on any of these runs (judge condition for cs.so eda30cec).

- rifle: standing ref_aim_rifle seq 33, ducked crouch_aim_rifle seq 30, both models. Flip at row 91 (+410 ms, same as onehanded). Intro frames 91-95: 0.0, 76.7578, 153.5156, 230.3906, 51.1484 (wraps) - identical to onehanded. Settled frame 179.1719 at rows 100 and 150, identical. Sequence timing is weapon-independent; only the sequence id/label changes.
- knife: standing ref_aim_knife, ducked crouch_aim_knife seq 73, both models. Flip row 91. Intro frames 91-95: 0.0, 30.7031, 61.4062, 92.1562, 122.8594. Settled frame 20.4688 at rows 100 and 150, identical.
- n=2 repeatability VERIFIED for the commissioned rows: intro runs (a3/b3, rows 91-95) byte-identical between replicates on every DUZHB line; settled rows 100/150 byte-identical; out1/out2 csv byte-identical (excl time col) on every cell.
- KNIFE STANDING-POSE JITTER (disclosed): knife rows 10 (standing) and 50-90 (standing pose held through the duck transition) differ between replicates in DUZHBB9/DUZHBM9 bone data, not only the frame= counter. Cause: the knife standing aim-idle animates the bones with the frame counter, which aliases between boots (the usp onehanded and m4a1 rifle standing poses are frame-stable at %.9g print precision). The commissioned intro and settled knife poses are unaffected. Treat knife standing-held rows as n=1 pose samples, NOT repeatability-measured.
- m4a1 standing rows differ between replicates only in DUZHBHDR/DUZHB9HDR frame= (aim-blend frame aliases; bone data identical), same disclosure as onehanded.
