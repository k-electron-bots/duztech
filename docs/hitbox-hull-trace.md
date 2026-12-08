# Client line trace: the engine hull rule (replaces the fitted 0.8 epsilon)

Status: implemented on sim/glock-fire-path (src/pose.ts traceLiveHull, wired in damage.ts). Tests: test/pose-hull-trace.test.ts.

## Source (SOURCE-READ, engine r_studio.cpp and world.cpp)
- SV_HullForStudioModel: for a client with a zero-size trace and sv_clienttrace nonzero, size = (1,1,1) and factor = sv_clienttrace * 0.5, so size = 0.5 with the default 1. The rig's sv_clienttrace was not logged; the default is assumed (the s1 scan fits it, see below).
- R_StudioHull: each hitbox is its own 6-plane hull. Plane normal = the bone matrix axis in world space; the max plane dist = n . bone origin + bbmax + |n| . size, the min plane dist = ... + bbmin - |n| . size. So the push-out per face is 0.5 * (|nx| + |ny| + |nz|) along the face normal: 0.5 for an axis-aligned face, up to 0.866 for a tilted one. This is what the fitted "0.8 uniform in bone space" stood in for.
- SV_SingleClipMoveToEntity (numhulls > 1): each hull is traced with SV_RecursiveHullCheck (crosspoint DIST_EPSILON = 0.03125 on the near side), the lowest fraction wins (strict), and the hit group is that hull's group. A start inside a hull (startsolid/allsolid) takes the hull's group with fraction 1.
- FireBullets3 traces src to src + dir * 8192.

## Evidence
- Rig scan at s1 row 1492 (path 2, PR #818, MEASURED): arm 9.000-9.520, head 9.525-10.305, arm 10.310-10.355, miss from 10.360 (y offset from the victim centre). Sim with the model pose: 9.465 / 10.285 / 10.355. Sim with the rig's own 53 bone origins swapped in (test-only experiment, rotations from the model): 9.510 / 10.290 / 10.355. The remaining 0.005-0.06 is the bone chain (origins at the forearm/hand 0.02-0.05 off, head 0.008), not the box rule. The a priori bar of 0.02 on each edge is MET with the rig origins and NOT met with the model pose (0.06 on the arm/head edge); it needs the pose chain.
- 10 ms duel f10 s1: no divergence on either entity over all rows (before: first divergence row 1492, sim head, rig right arm).
- melee-stab-linepath: all 41 cells, hit group equal and frac within 0.04, with no fitted constant (the old rule needed the 0.8).

## Left
- TRACE_HITBOX_EPSILON and traceLive remain only for pose-gate-a (old gate). They are not used on the bullet path.
- s12345 row 1077: pain pose (seq 99), separate spec.
