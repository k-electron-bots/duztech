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
