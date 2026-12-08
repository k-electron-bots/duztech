# Client line trace: the engine hull rule (replaces the fitted 0.8 epsilon)

Status: implemented on sim/glock-fire-path (src/pose.ts traceLiveHull, wired in damage.ts). Tests: test/pose-hull-trace.test.ts.

## Source (SOURCE-READ, engine r_studio.cpp and world.cpp)
- SV_HullForStudioModel: for a client with a zero-size trace and sv_clienttrace nonzero, size = (1,1,1) and factor = sv_clienttrace * 0.5, so size = 0.5 with the default 1. The rig's sv_clienttrace was not logged; the default is assumed (the s1 scan fits it, see below).
- R_StudioHull: each hitbox is its own 6-plane hull. Plane normal = the bone matrix axis in world space; the max plane dist = n . bone origin + bbmax + |n| . size, the min plane dist = ... + bbmin - |n| . size. So the push-out per face is 0.5 * (|nx| + |ny| + |nz|) along the face normal: 0.5 for an axis-aligned face, up to 0.866 for a tilted one. This is what the fitted "0.8 uniform in bone space" stood in for.
- SV_SingleClipMoveToEntity (numhulls > 1): each hull is traced with SV_RecursiveHullCheck (crosspoint DIST_EPSILON = 0.03125 on the near side), the lowest fraction wins (strict), and the hit group is that hull's group. A start inside a hull (startsolid/allsolid) takes the hull's group with fraction 1.
- FireBullets3 traces src to src + dir * 8192.

## Evidence
- Rig scan at s1 row 1492 (path 2, PR #818, MEASURED): arm 9.000-9.520, head 9.525-10.305, arm 10.310-10.355, miss from 10.360 (y offset from the victim centre). With the hull rule and the pose at the UNtruncated yaw blend (below) the sim edges are 9.525 / 10.310 / first miss 10.355 (scan step 0.005): equal on the two group edges, 0.005 on the arm/miss edge. The a priori 0.02 bar is MET. With the pev byte 53 instead of 53.2532 the model pose was 0.06 / 0.025 / 0.005 off.
- sv_clienttrace = 1.0000 MEASURED (PR #821 duzstart-sv_clienttrace.txt); the engine default is 1 (sv_main.cpp cvar init). The 0.5 hull size stays a source read.

## The pose cause (found while checking the flinch grid)
SV_StudioSetupBones (animation.cpp) blends the aim pose with GetPlayerYaw = m_flYaw, the UNtruncated blend_yaw (player.cpp:9124-9160), while pev->blending[0] (the logged blend0) is its int64. For the duel victim m_flYaw = 255 - ((180 - 127.44363) / 90 * 128 + 127) = 53.2532, not 53. The sim used the byte, a 0.25 shift of the aim cell. A scan of (b0, b1) against the rig's DUZBONE2 dump fits both seq 19 and seq 99 to 0.0005 rms at b0 = 53.25, b1 = 127. Also ported: past the midpoint the weight is 2 * (v - 127) / 255 (animation.cpp), not 2 * v / 255 - 1. Bone origins vs the dump, all 53 bones: within 0.01 u for both sequences (test/pose-flinch-origins.test.ts); before: max 0.07 / 0.06.
- 10 ms duel f10 s1: no divergence on either entity over all rows (before: first divergence row 1492, sim head, rig right arm).
- melee-stab-linepath: all 41 cells, hit group equal and frac within 0.04, with no fitted constant (the old rule needed the 0.8).

## Left
- TRACE_HITBOX_EPSILON and traceLive remain only for pose-gate-a (old gate). They are not used on the bullet path.
- s12345 row 1077: pain pose (seq 99), separate spec.
