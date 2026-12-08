# flinch-gates: ShouldDoLargeFlinch gates (crouching victim, moving victim)

Oracle: ReGameDLL source build on retail HLDS, aim_duztec, cs.so 578de5a4703dd9cfb6d9824058c768c7 (../rig-duel.patch.txt). Shooter ent 1 awp, scope 1 (fov 40), at x -2129.99, 10 ms rows, seed 1, 2 shots 2.0 s apart per cell, n=2 (r1, r2). Setup: stream-driven bot_add fake clients, bot AI skipped under DUZ_DUEL, no bot AI. Victim ent 2 usp, hp 9999, armor 0. Generators: gen-lf.py.txt, run-lf.sh.txt (VDUCK, VGEN, TZ2 env), gen-vmove.py.txt, lf-an.py.txt. Per-hit tables: per-hit-16-ticks-r1.txt. Row logging: out2 columns flags, vx, vy, vz, ox, oy, oz per tick; the speed and flags at the hit tick are the row with time = hit time.

Source gates under test [R] (player.cpp ShouldDoLargeFlinch 9377 and the impulse branch ~1232-1255): no large flinch when FL_DUCKING is set; the knockback impulse needs 3D speed < 300 before the impulse.

## cv-awp-s1: crouching victim (DUZ_DUEL, victim stream holds IN_DUCK from row 0)
Aim z -25 (ducked victim, origin z -45.9688). Flags at the hit tick (201.71): 25096 = 8712 + 16384, so FL_DUCKING is set (duck state reached about 0.4 s after the key, well before 201.71). Hit 1 and hit 2: hg=1 (head), dmg 456 (post armor 0 hp drop, victim hp 9999 to 9543). MEASURED: victim velocity stays 0 on all 16 ticks after the hit, origin unchanged (no knockback), flinch seq 100 held 6 ticks (+0..+5, frames 0, 0, 76.76, 153.52, 230.39, 255), then seq 16 (crouch idle) at +6. This is the small-flinch branch (TakeDamageImpulse 0.5 path), no impulse.
r1 = r2 on events, out1 and out2 common rows.

## mv-awp-s1: moving victim above 300 u/s (3D)
Victim stream (gen-vmove.py, WALK 100, JUMP 167): walks away at fwd 400 (capped 250 u/s) and jumps at row 167, so at the hit tick (201.71, 4 rows later) velocity is (-250, 0, 236.3282), 3D speed 344.0218, flags 8200 (airborne). Aim z 0, hit 1 = hg5 (right arm), seq 99 (large flinch animation plays, hold 6 ticks, frames 0, 0, 76.76, 153.52, 230.39, 255). MEASURED: velocity does not change from the hit: vx stays -250 on +0..+5, vz keeps falling by 8 per tick (236.3282, 228.3282, 220.3282, ...). No knockback impulse applied above 300. Hit 2 (203.72, hg5): the victim velocity logs (0, 0, 0) at the hit tick although the stream still holds fwd 400 (cause not investigated), then impulse 95.2120 at +1 (the standing awp case gives 107.7120). Hit 2 is not a designed cell. Not covered: 3D speed exactly near 300, and lower-speed moving victims.
r1 = r2 on events and out1/out2 common rows.

## Notes per judge
- The moving-victim cell is also airborne (flags 8200). The source has no onground gate, only the strict 3D speed test (< 300) at player.cpp 9372-9395 and 1232-1252; the sim implements the speed test only. The 300 boundary (airborne victim at about 299 and about 301 u/s) is OPEN and unmeasured; it is captured only if a campaign cell hits it.
- Hit 2 of the moving cell: unexplained, not analysed, not pinned (likely stopped by a wall, INFERRED, not checked). Only hit 1 of each cell is a pin.

## Limits
Seed 1 only, awp only, n=2, a single speed above 300 (344.02). Crouch gate tested only with the victim fully ducked (FL_DUCKING set), not during the duck transition. Hit-group mapping at the crouched victim comes from the aim point, not calibrated per seed.
