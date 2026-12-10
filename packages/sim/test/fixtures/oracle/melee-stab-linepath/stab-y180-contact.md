# Knife stab vs a facing-toward victim: contact geometry (rig capture 2026-12-06)

Rig and setup as stab-reach-frontstab.md: victim yaw 180 (view yaw pinned by DUZ_V2_YAW), pitch 0, attacker yaw 0 pitch 0, attack2 at row 300, victim hp not pinned (read rows 290-361), knife wid 29, victim holds USP wid 16, no weapon state bits. New in this set: the DUZKNIFE2 trace line (rig-recipe README) logs the LINE and FINAL trace src, tr.vecEndPos, startsolid/allsolid, plane normal, and ent 2's origin, angles, v_angle, sequence, frame and gait yaw. Files: ext-y180-dN-p0 .in.csv, .out.csv, .trace.txt.

| dist | LINE frac/hg | LINE src.x | LINE end.x | startsolid | contact x | plane normal | hp after | damage |
|---|---|---|---|---|---|---|---|---|
| 20 | 0.186 / hg1 | -1172 | -1166.047 | 0 | -1166.05 | (-0.877,-0.042,-0.478) | -160 | 260 (head x4 on a 65 stab) |
| 24 | 1.000 / hg5 | -1176 | -1144 | 1 | n/a (start inside solid) | (0,0,0) | 100 | none |
| 28 | 0.030 / hg5 | -1180 | -1179.025 | 0 | -1179.03 | (-0.990,-0.031,0.140) | 35 | 65 |
| 32 | 0.155 / hg5 | -1184 | -1179.025 | 0 | -1179.03 | same | 35 | 65 |
| 36 | 0.280 / hg5 | -1188 | -1179.025 | 0 | -1179.03 | same | 35 | 65 |

Victim state at the stab (all cells): origin (-1152,-896,-27.969), pev->angles yaw 180.000, pev->v_angle yaw 180.000 (body yaw equals the pinned view yaw, so no lagging pose), sequence 19 (ref_aim_onehanded), frame varies per run (4 to 236), gait yaw 169.563.

## Reading
- The oddity is explained by geometry, not by a trace bug: the LINE trace ends at the same x = -1179.025 for 28, 32 and 36u, i.e. 27.0u in front of the victim origin (victim faces -x), with a plane normal pointing toward the attacker and hg5 (right arm). The aim-pose arm box extends about 27u forward of the victim origin at eye height, so the contact is the arm, independent of how far the attacker stands. With the attacker 36u from the origin that is 9u from the attacker, which matches the earlier 0.280 reading (0.280 x 32 = 8.96u).
- At 24u the attacker's eye (x=-1176) is already inside that solid (startsolid=1): the LINE trace returns frac 1.0 with the entity, and no damage. This is the same non-contact as the earlier y180-d24 capture, now explained: the stab starts inside the arm hitbox.
- At 20u the eye is past the arm box on the near side and the line hits the head (hg1, 14u in front of the origin, plane normal tilted) for 260 = 65 x 4: a front stab to the head takes the x4 hitgroup multiplier on a 65 stab. This contradicts the earlier claim in the judge ruling that hitgroup does not modulate stab damage: it was established at hg0 (hull fallback) and hg2/3 backstabs (195 all hitgroups tested). A head hit at hg1 is the first line-hit capture that shows a multiplier. One sample.
- Victim body yaw: pev->angles yaw = pev->v_angle yaw = 180 at the stab in all five cells. The lagging-studio-pose hypothesis is not supported by pev->angles. This does not read the animation pose directly (the sequence frame is random per run).
- Limits: single sample per cell; ent 2 only; the arm box extent is inferred from the line end x, not from the model.

## md24d (2026-12-10): the d24 cell vs a DUCKED victim - clean-miss whiff

Same geometry as ext-y180-d24-p0, victim ducked (DUZ_V2_BTN=4, IN_DUCK held through PLAYER_RUN_MOVE) and position-pinned at its measured ducked rest (DUZ_V2_POS z=-45.9688). n=2 byte-identical. Outcome: NO damage - but the mechanism differs from the standing cell: the stab LINE misses entirely (frac 1.0, ent 0, startsolid 0; the ducked hull top origin+32=-13.97 sits 3u below the attacker eye z=-10.969), and the FINAL hull fallback reports the victim startsolid=1/allsolid=1 ent 2 at frac 1.0 (no damage per the frac-1.0 rule). Victim pose of record (DUZHBHDR): seq 16 crouch_aim_onehanded frame 51.1484, blend 64,127 (stationary duck), gaitseq 2, gaityaw 135.0, org -1152,-896,-45.9688, duck hull mins -16,-16,-18 maxs 16,16,32, flDuckTime=0 settled (differs from the duel replay duck state, recorded as-is). DUZPRB along the stab line: world frac 0.0322227 (end -912.0312,-896.0000,-10.9688). Fixture is keyline-trimmed: the out.csv carries the delivered row-300 rows verbatim.

Provenance: rig cs.so md5 4c9ce80d0cb30672ed27f5c407479a14 (ReGameDLL 1f16a7f source build + additive env-gated rig hooks, inert when unset; the 12-06 sweep keylines remain under 52f47f2499d7449cdb98c664cf9444c8). The victim pose was FORCED by the frame-freeze hooks (DUZ_V2_SEQ=16 / DUZ_V2_FRAME=51.1484) - do not read it as free-running.

## md24h (2026-12-10): the HIT class bracket - ducked victim, attacker pitch +35

md24d's geometry with the attacker pitched +35 down (a pitch-0 line passes ~3u above the ducked silhouette at any distance, so the hit class needs the downward pitch; a first +30 attempt grazed the head corner, plane normal -0.43,0.41,0.80 - kept as a boundary datum). n=2 byte-identical, rig cs.so md5 4c9ce80d0cb30672ed27f5c407479a14, same frame-freeze provenance as md24d (pose forced by DUZ_V2_SEQ=16 / DUZ_V2_FRAME=51.1484; blend 64,127 stationary duck, gaityaw 135.0, flDuckTime=0). Result: LINE and FINAL frac 0.548 hg 1 ent 2, startsolid 0, no fallback - a front stab to the ducked victim's head takes the x4 hitgroup multiplier: 260 = 65 x4, victim hp 100 -> -160 (the same damage class as the standing d20 head cell). The fixture's row 299 is reconstructed from the runner's reported pre-stab hp 100 so the hp-drop read carries the damage; row 300 is verbatim. The DUZPRB/DUZPRBX rows are a PASSIVE-HOOK ARTIFACT and are NOT asserted (judge 12-10): the probe fires inside the victim's own hook context and the engine's hitbox trace does not resolve the pinned pose there (a horizontal torso control ray also read ent=0); they are carried verbatim for provenance only.
