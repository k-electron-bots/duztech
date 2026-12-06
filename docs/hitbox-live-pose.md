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

## Line-trace box tolerance (judge-accepted fitted [R] value, cause OPEN)
LINE_BOX_DELTA = 0.8 bone-space units added to every side of every hitbox for line/bullet traces. Fit source: the 41 melee-stab-linepath
cells (tools/mdl/live_pose_gate.py; pose = pose_grid at gaitYaw = aim - 10.55, b0 113, b1 127). Scan (hitgroup mismatches / frac rms):
| delta | hg mismatches | frac rms |
| 0.0 | 6 (y180 hand cells land on the head) | 0.087 (stab-y0 1-1.4u long) |
| 0.5 | 0 | ~0.01 (2 cells > 0.02) |
| 0.6 | 0 | 0.0088 |
| 0.7 | 0 | 0.0054 |
| 0.8 | 0 | 0.0032 (max 0.005) |
| 0.9 | 0 | 0.0055 |
| 1.0 | 2 (p60 cells) | max 0.014 |
| 1.2 | 4 | max 0.104 |
| 1.4 | 7 | max 0.186 |
Uniform across groups (head, chest, stomach, arms, legs fit with the one value). Rule: new fixture batches are checked at 0.8 as-is (never re-fit);
a cell failing only under 0.8 reopens the gate; a refit needs a second independent batch plus a cause hypothesis. Cause: open question on the pose row.

## Walking / moving branch (dump: fixtures walk1.trace.txt, DUZ_BONEDUMP1 on the replay bot, runw.sh)
- Pose for moving victims = same grid pose, gait = gaitsequence (walk 3 / run 4 ...) FRAME 0 (not m_flGaitframe, not pev->frame), rotated by the engine's
  m_flGaityaw: 0.068u rms (walk), 0.097u (run), max 0.38u over 52 bones (bone 52 excluded, 8.9u, weapon bone, no hitbox).
- Moving gait yaw follows movement direction (header gaityaw: -87 strafing, 180 backing, 91 side) and blends: b0 = 255 - ((aim - gait)/90*128 + 127).
- Airborne sample (vel z -168) rms 6.8u, gait sequence lagging; not covered.

## Why the rig victim's gait yaw is -10.437 / +37.875 (resolved; per-tick log: fixtures gait-y180-d28.trace.txt, DUZ_GAITLOG=1, runbg.sh)
The rig pins the passive victim with UTIL_SetOrigin every frame. On the first frame after spawn m_prevgaitorigin is the old spawn position, so
StudioEstimateGait sees a huge est_velocity and takes the MOVING branch: m_flGaityaw = atan2(est.y, est.x), and CalculateYawBlend flips it by 180 when the
view differs by more than 120 deg and m_flGaitMovement != 0.
- Pre-restart: spawn (-2368,-672) -> pin (-1152,-896): heading atan2(-224,1216) = -10.437. View 0: gait -10.437. View 180 (diff 190.4 > 120): gait 169.563 (matches the dump).
- Post-restart: prev (0,0,0) -> pin: heading atan2(-896,-1152) = -142.125; view 0 flips to +37.875 (matches b0=181); view 180 stays -142.125 (log 22.70 s).
- After that the origin is static so the stationary branch freezes the value (step < 0.1 deg).
So the oracle victim poses are a harness artifact of the pin teleport; in real play gait yaw follows the sim's own movement (port of the moving + stationary branches).
Cell victim-state recipe for fixtures: h = -10.437 (rows <= 361) or -142.125 (after the restart); gait = h, flipped +-180 when the view differs by more than 120.

## Weapon classes (other aim sequences)

Same pose model, only the aim sequence changes (`pose_grid(..., seqname=)`; fit tool `tools/mdl/live_pose_classfit.py trace seqname seqnum`; dumps in `oracle/live-pose-classes/`, victim weapon set with `DUZ_V2_GIVE`).

| class | aim seq | frames | pre-restart rms / post-restart rms (u) |
|---|---|---|---|
| onehanded | 19 | 2 | 0.008-0.2 (see above) |
| rifle (M4A1) b1=127 | 33 | 2 | 0.009 / 0.082 |
| rifle pitch -30 (b1=42) / +30 (b1=212) | 33 | 2 | 0.009, 0.030 / 0.110, 0.081 |
| knife | 75 | 31 | 0.005 / 0.080 (with pev->frame) |
| dualpistols (elite) | 26 | 31 | 0.011 / 0.098 (with pev->frame) |

Animated aim sequences (knife, dualpistols: 31 frames) ARE animated on the server: sample frame f = pev->frame*(numframes-1)/256 with lerp/slerp between floor and floor+1 (StudioSetupBones interpolation). Frame 0 only leaves 0.3-1.5u rms error; interpolated fits 0.005-0.1u; non-interpolated 0.07-0.16u. The gait sequence stays frame 0 only (walk dumps).

### Aim-frame phase (pev->frame) for animated aim sequences

Source (ReGameDLL, /regamedll/dlls): `CBasePlayer::PostThink` calls `StudioFrameAdvance()` every server frame (player.cpp ~4009 / 5466). `CBaseAnimating::StudioFrameAdvance` (animating.cpp:14-42): `dt = time - animtime` (0 if dt <= 0.001; 0 when animtime was 0), `pev->frame += dt * m_flFrameRate * pev->framerate`, wrap `frame -= int(frame/256)*256` when `m_fSequenceLoops`, else clamp to 255 and set finished. `m_flFrameRate = fps*256/(numframes-1)` from `GetSequenceInfo` (animation.cpp:220-245, set by `ResetSequenceInfo`). So knife (12 fps, 31 frames) = 102.4 frame units/s (2.5 s loop), dualpistols (10 fps) = 85.33/s (3.0 s loop).
Reset: `SetAnimation` sets `pev->frame = 0` when the desired aim sequence differs from `pev->sequence` or the sequence does not loop (player.cpp ~2813, 2836, 2851, 3108-3127), then `ResetSequenceInfo`.
Hitbox sampling: f = pev->frame*(numframes-1)/256, lerp/slerp floor..floor+1 (fits 0.005-0.1u). 
Verified on the rig (DUZ_FRAMELOG logs every `StudioFrameAdvance` of the victim, bone dump off; oracle/live-pose-classes/fr-knife-framelog.trace.txt): `m_flFrameRate` = 102.4 for knife seq 75 (and 7680 = 30*256/1 for the 2-frame onehanded aim seq 19). Every logged step satisfies `frame += interval * rate` exactly (e.g. interval 0.01011 -> +1.035; 0.030 -> +3.072; 0.035 -> +3.584). So the source formula is confirmed for the first four ticks after the weapon switch, where interval ~ 0.0101 s (one server frame) and frame starts at 0 on the sequence change.
Rig artifact (not game behavior): later, the passive victim's think runs at interleaved `gpGlobals->time` values (the time goes backwards between calls, `animtime` lags it), so `interval = time - animtime` becomes 0.027-0.05 s and the per-header frame steps look 3-20x too large. The earlier bone dumps (frame deltas aliased/growing) were this artifact, not a different rate. The pose uses whatever pev->frame the engine holds, so the fits (0.005-0.1u) are unaffected; the sim should advance the aim frame by `dt * fps*256/(numframes-1)` per server frame with frame reset to 0 on an aim-sequence change (source above).

### Class fit table (live dumps, b1=127, gait seq 1; rms in u, pre-restart / post-restart)

| class | aim seq | frames | fit | table |
|---|---|---|---|---|
| rifle (M4A1) | 33 | 2 | 0.009 / 0.082 (+ pitch rows 0.009-0.11) | pose-grid-rifle.ts |
| ak47 (also galil) | 80 | 2 | 0.009 / 0.082 | pose-grid-ak47.ts |
| mp5navy | 39 | 2 | 0.007 / 0.088 | pose-grid-mp5.ts |
| shotgun (m3) | 45 | 2 | 0.007 / 0.094 | pose-grid-shotgun.ts |
| m249 | 51 | 2 | 0.011 / 0.080 | pose-grid-m249.ts |
| hegrenade | 56 | 2 | 0.007 / 0.066 | pose-grid-grenade.ts |
| c4 | 62 | 2 | 0.010 / 0.046 | pose-grid-c4.ts |
| knife | 75 | 31 | 0.005 / 0.080 | pose-grid-knife.ts |
| dualpistols (elite) | 26 | 31 | 0.011 / 0.098 | pose-grid-elite.ts |

Not yet dumped: carbine seq 13 (m4a1 uses rifle 33; no stock weapon found that selects it), shield sequences (85-98), crouch aim variants (crouch_aim_*; ducked victim), the second dualpistols seq 69, sg550/awp classes if distinct.

### Crouched (ducked) victim

Rig hook DUZ_V2_BTN=4 (IN_DUCK on the passive victim's pmove command; runbd.sh). Ducked victim: gaitsequence 2 (crouch_idle, frame 0 only), aim seq = `crouch_aim_<class>`, and the gait yaw clamps to aim-45 (b0 = 64) in the pre-restart rows; post-restart the victim stood again (not used). Pose model unchanged (gait = gaits[2]); fits rms 0.000u for onehanded (16), rifle (30), mp5 (36), shotgun (42), m249 (48), grenade (58, 31 frames, frame-sampled), c4 (60), knife (73), ak47 (77), dualpistols/elite (22, 31 frames). Tables: packages/sim/src/pose-grid-crouch.ts (CROUCH_GRIDS: cells per class, animated classes carry frames/animIdx/animData). Not dumped (derived [R]): carbine (10), shield* (83-97). Dumps: oracle/live-pose-classes/cr-*.

### Shield classes (standing)

Victim holding weapon_shield (DUZ_V2_GIVE=weapon_shield): aim seq 94 (ref_aim_shieldgun), gait 1: fits 0.010 / 0.075u (pre / post restart). Table: packages/sim/src/pose-grid-shield.ts (SHIELD_GRIDS). SHIELDGREN (85), SHIELDKNIFE (89), SHIELDED (98: shield drawn) are derived [R] and not dumped (the rig hook gives one item, so a shield plus knife/grenade pair needs a hook change). Crouched shield classes are derived [R] too (pose-grid-crouch.ts).
