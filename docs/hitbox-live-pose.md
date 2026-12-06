# Live onehanded pose (engine truth) - WIP, parity of docs/hitbox-bone-armed-frame0.md seq 19

Source: rig hook DUZ_BONEDUMP (rig-recipe/regamedll-rig.patch): victim bot prints 53 bone origins
(GET_BONE_POSITION; origins only) every N frames. Fixture: packages/sim/test/fixtures/oracle/live-pose-onehanded/
(bone2-y0-d24: victim yaw 0, USP, seq 19; bone4-y180-d28: yaw 180; runb.sh drives it).

Findings
- Pose is static: pev->frame cycles 0..255 but bone origins vary 0.0000 over 114 samples (blend0=113) and 611 (blend0=181).
- blend0=113 before the join-induced round restart (rows <= 361, where every stab lands), 181 after. blend1=127.
- The sim table (frame 0, center blend, aim sequence only) was wrong in three ways:
  1. sub-animation blocks are numbones*12 bytes apart (hitbox.block_size mis-addresses them);
  2. pose = aim seq (ref_aim_onehanded) blended at cell 3.888 (blend0=113) / 4.431 (181) with slerp,
     pelvis/hip subtrees from gait idle1 frame 0;
  3. the whole model is rotated about the vertical by a body-yaw offset: -10.40 deg at blend0=113, +37.97 at 181
     (world yaw = entity yaw + offset; checked at entity yaw 0 and 180).
- tools/mdl/live_pose.py reproduces the live origins: 0.029u rms (max 0.067u) at 113, 0.017u rms at 181.

Pinned condition (read this before using the table)
- The onehanded table in packages/sim/src/hitbox-bones.ts is truth ONLY at blend0=113 (yaw -10.40, cell 3.888).
  At blend0=181 the pose is yaw +37.97, cell 4.431 (python3 tools/mdl/live_pose.py urban.mdl --yaw 37.97 --cell 4.431 --ts).
  Follow-up (judge): if the sim can hold onehanded aim at other blend0, model blend0 interpolation. Eval lanes must
  record which blend0 their capture used.
- Other 10 pose classes still use the frame-0/center method and are expected to be wrong too (re-derive per class).

Validation against binary stab traces (new boxes, ray/face checks)
- y180 right hand (hg5, bone 26) front face x=-1179.10 vs binary contact -1179.025 (d28/32/36).
- y0 d24 pitch -10: hg1 end (-1146.13,-5.70) vs binary (-1147.099,-5.873); pitch 30: hg3 (-1158.42,-21.12) vs binary (-1159.130,-20.708).
- Known residual: y0 end points 0.6-1u off, hitgroups right, cause unknown. Reopen trigger (judge): any y0 cell that
  disagrees on hitgroup reopens the onehanded pose, not the cell.
