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
