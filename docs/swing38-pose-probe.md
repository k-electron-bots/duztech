# swing38 pose probe: can any ref_aim_onehanded pose put a stomach box on the +38 knife line?

Driver: `python3 tools/mdl/swing38_probe.py urban.mdl` (stdlib only, reuses tools/mdl/hitbox.py). Model: retail urban.mdl (md5 44718fbdd2dba087a15c2270ba1ea8be), not committed.

## Ray
From melee-hull-swing38 row 300: attacker (-1192,-896,-27.9688), pitch +38 (down), yaw 0; victim (-1152,-896,-27.9688), yaw 0 (the victim's own view yaw as recorded, body yaw not separately recorded). Eye = origin + (0,0,17) (view_ofs, GetGunPosition), length KNIFE_SWING_DISTANCE 48 (weapons.h). Model space: z=0 at feet (origin-36). Boxes are bone-space OBBs, tested with a slab test in bone space.

## Results (probe output)
- Baseline (seq 19 ref_aim_onehanded, frame 0, center cell 4): first hit R Thigh (hb4, group 7 leg) at t=40.59. Reproduces the judge's t=40.63 within 0.04. Closest approach to any stomach box: 4.40u.
- (i) frame sweep: ref_aim_onehanded has 2 frames. Frames 0 and 1 x all 9 cells (18 poses): first hit is the right leg in all 18 (t 39.69..41.04); no stomach box on the path in any; closest stomach approach 3.91..4.55u.
- (ii) cell sweep: covered above (all 9 cells). No cell helps.
- Gait composition (legs/pelvis from idle1 via the SDK Spine/Pelvis bone-copy rule, both copy-initial variants, 61 gait frames x 18 aim poses = 2196 poses): right leg first in all, 0 stomach hits, closest approach 3.91u (copy from aim) / 4.08u (copy from gait).
- Needed margin (iii): about 3.9 to 4.5u of box expansion (or equivalent) would be needed before the nearest stomach box touches this ray in any tested pose. The two stomach boxes are hb0 (bone 1 Pelvis) and hb7 (bone 3 Spine1).
- Victim body yaw sweep (every 15 deg, aim pose, 18 poses each): stomach box on the path in 0 of 432 poses. First hit is right leg for yaw 300..45, left leg (or shield box hb20) for yaw 135..240, miss at 60..120 and 255..285.
- Arm layout: ref_aim_onehanded centre frame 0: L arm +34.6 forward, R arm -35.1 rearward at z 51.4..59.3 (matches the judge). Across all 18 frame/cell poses: L arm max forward x 34.0..37.0, R arm min x -35.9..-33.8, z 49.8..59.3. idle1 frame 0 gives the same layout (L 34.6, R -34.9, z 50.4..59.1). So the arms stay horizontal and extend along the model x axis in every aim cell and frame the model offers; no frame or cell changes it.

## Reading
Under per-bone OBB tracing no tested pose (frame, cell, gait frame, body yaw) makes a stomach hit on the +38 line. The stomach 18 therefore does not come from a pose variation of this model. Remaining candidates: a different trace rule on the binary side (margin >= ~4u, or the hull path assigning the hit; the swing falls back to a hull trace when the line misses), a body yaw/pitch of the victim different from the recorded view angles, or bone controllers not modeled here. Victim facing for the 12-03 wallpen sessions could not be checked: those CSVs are not on the rig or in prior transcripts.
