# hitbox-dump: live trace-hitbox dumps, standing and ducked, both duel models (cs.so d4834dfb683f1ec30dcaf085fc10fefd)

Requested by the sims lane for cv-awp-s1 (sim ducked hitboxes were standing boxes z-scaled; rig hits crouched head hg1 dmg 456 at row 171). Bars a priori (judge): per-hitbox model-space min/max; standing AND ducked poses; both player models the duel uses; the fully-ducked frame AND the duck-transition frames; distinct from the PM collision hull (ledger row 1.325); sv_clienttrace stays 1.0.

bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Victim idle, usp, at -1929.99,-987.99,-27.9688 facing yaw 180; IN_DUCK pressed at stream row 50 (10 ms rows) and held. Streams: gen-hb.py.txt (hb.in1.csv idle shooter, hb.in2.csv ducking victim). Runs: run-hb.sh.txt.

## Line formats
- DUZMODELS: player models of ent 1 / ent 2 this boot.
- DUZHBHDR: row, model, sequence + label, frame, flags, bInDuck, flDuckTime, origin, angles, PM hull mins/maxs, view_ofs.z, sv_clienttrace, numbones, numhitboxes. The hull fields are the PM collision hull (context for row 1.325), NOT the trace hitboxes.
- DUZHBDEF: per hitbox: index, bone, hit group, model-space bbmin/bbmax straight from the studio header (mstudiobbox_t). Static per model; dumped per row for self-containment.
- DUZHBB: per bone: origin + angles from GET_BONE_POSITION. MEASURED: angles are all 0.00000 server-side on this engine; rotation is NOT available from this API. Use DUZHBM.
- DUZHBM: per bone: the 3x4 bone matrix (row-major rotation + world translation), produced by driving the engine's own SV_StudioSetupBones (animation.cpp) with the victim's live pev state (frame, sequence, angles, origin, controller, blending). This is the same function the engine calls for hitbox traces; world hitbox = DUZHBM[bone] * DUZHBDEF box. Rig-only refactor: body split as SV_StudioSetupBonesHdr so the rig passes the already-resolved header; the engine-facing path is unchanged. Cross-check: DUZHBM translation column equals DUZHBB origin on every bone at print precision.

## Cells
- hb-a1, hb-a2: victim CT = models/player/urban/urban.mdl, dump rows 10 (standing), 50 (press), 60/70/80/90 (+100..+400 ms), 100 (+500 ms), 150 (+1 s). n=2.
- hb-a3: same, rows 91-95 (the flip boundary and crouch intro).
- hb-b1, hb-b2: victim T = models/player/terror/terror.mdl (DUZ_FIRST=ct DUZ_SECOND=t), same rows as a1/a2. n=2.
- hb-b3: same, rows 91-95.

## Findings (all MEASURED on these files)
- Duel models are deterministic across 5 boots: ent 1 terror, ent 2 urban (skin path: rig BotProfile.db profiles all Skin=0, so slot 6 fallback; the model pick is repeatable on this rig [INFERRED: engine RNG draws the same first values each boot]).
- All 21 DUZHBDEF defs are byte-identical between urban and terror. Bone transforms differ (e.g. head bone b=7 at row 150: a1 vs b1 DUZHBM).
- Duck transition: the standing pose (seq 19 ref_aim_onehanded) is held UNCHANGED from the press through +400 ms (rows 50-90; only view_ofs drops, 17 -> -6; hull unchanged; flDuckTime 1000 -> 600; bInDuck=1). There is no pose interpolation during those 400 ms.
- The flip is at +410 ms (row 91): sequence steps to 16 crouch_aim_onehanded frame 0, FL_DUCKING set (flags 8712 -> 25096), hull steps to mins -18 / maxs 32, flDuckTime 590. The crouch intro then animates: rows 91-95 frames 0.0, 76.7578, 153.5156, 230.3906, 51.1484 (wraps); settled by +500 ms (row 100 frame 179.1719, identical at row 150). Identical timing on both models.
- Origin z steps DOWN 18 at the flip (rows 91, 100, 150: org z -45.9688 vs standing -27.9688), on the same command as the hull swap; feet stay planted (standing bottom -27.9688 - 36 = -63.9688 = ducked bottom -45.9688 - 18). The crouch pose raises the head bone about +3.1 relative to the origin (head bone b=7 height over origin: standing 17.46, ducked 20.58), so the net head world drop is about 14.88, not 18 (head bone world z: standing -10.50784, fully ducked -25.38456, urban). Head box def (both models): h=11, bone 7, group 1, bbmin -0.33,-4.50,-2.50 bbmax 8.00,4.50,2.50.
- n=2 repeatability VERIFIED: hb-a1 vs hb-a2 and hb-b1 vs hb-b2 are byte-identical on every DUZHBDEF/DUZHBB/DUZHBM line. DUZHBHDR frame= jitters within +/-0.05 on standing rows between replicates (aim-blend frame); the bone matrices are unaffected at 1e-6 print precision.
- sv_clienttrace = 1.0000 on every header.
