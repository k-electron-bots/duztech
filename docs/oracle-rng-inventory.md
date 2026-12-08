# RNG inventory: random draws reachable in the duel oracle paths (ReGameDLL, aim_duztec)

Source: the ReGameDLL tree used for the oracle build (regamedll/dlls, regamedll/pm_shared). Line numbers are from that tree with the rig patch applied (duel/rig-duel.patch.txt; lines near the patched sites shift by the patch). Labels: [R] read from source, MEASURED in a log, INFERRED, [U] unverified. Bot AI is off in every cell (bot_add fake clients driven by input streams, AI skipped under DUZ_DUEL), so regamedll/dlls/bot and hostage code are out of scope.

## 0. How the two RNG families work (the base fact)
- RANDOM_LONG / RANDOM_FLOAT go to the engine RNG (engfuncs). Unseeded in the rig, not reproducible between runs.
- UTIL_SharedRandomLong / UTIL_SharedRandomFloat (util.cpp 45-75) call U_Srand(seed), which sets glSeed = seed_table[seed & 0xFF] (util.cpp ~46-48). Only the LOW 8 BITS of the seed matter, so there are 256 distinct seeds. For Long the seed is (high + low + seed); for Float it is seed + bits(low) + bits(high). Consequence [R]: any stream indexed by a counter repeats with period 256, and adding a multiple of 256 to a seed changes nothing.
- Correction to duel/kb-flip/README.md (merged in #856): it says DUZ_KBSEED sets the draw seed to 0xD1000 + KBSEED*65536 + k. That multiplier does nothing (low byte unchanged). No kb-flip cell used KBSEED, so no cell data is affected. An interim rig (cs.so 1e2aca57) used KBSEED*7919; it is superseded by the rig-local PRNG below.
- Confirmed in the rig (MEASURED, duel/rng-pin/): per-command seeds 1 and 257 (differ only above the low byte) give identical spread: DUZFB x=-0.7593079 y=0.0934448 on every shot in both cells (sm-s1, sm-s257). The FireBullets3 spread (cbase.cpp 1341-1342) has at most 256 distinct seeds per weapon-spread draw.

## 0b. Rig PRNG for the pinned draws (first on cs.so 8c15ecfda22f1a14de9d81de37124a11; current build c276213ce8c0618fe60fd71b072e64ab adds the cell-seed latch)
DUZKICK and DUZKB no longer use UTIL_SharedRandom*. Under DUZ_DUEL both use a rig-local splitmix64: state = cellSeed * 0x9E3779B97F4A7C15 + tag * 0xD1 (+ DUZ_KBSEED * 0xA24BAED4963EE407 if set), draw k = mix(state + (k+1) * 0x9E3779B97F4A7C15) with the standard splitmix64 finalizer. cellSeed is latched ONCE per cell (cs.so c276213ce8c0618fe60fd71b072e64ab and later): env DUZ_CELLSEED if set, else the FIRST ent-1 row with seed>=0, else 0; it is never re-latched mid-cell, so a varying per-command seed column cannot change cellseed= partway through. Campaign runs set DUZ_CELLSEED from the cell name (run-duel.sh derives it from a trailing -s<digits> in the out-prefix basename when the env is unset). Stream files stay headerless; the cell seed lives in the manifest row and the cell directory name. MEASURED: stream with first row seed 5 and all later rows seed 9 gives cellseed=5 on every DUZKICK/DUZKB line; DUZ_CELLSEED=7 gives cellseed=7 with draws matching splitmix64(7) computed independently (4,1,6,3 for range 7, k=0..3). tag 1 = head kick (float in [-1, 1) from the top 53 bits), tag 2 = KickBack (integer 0..direction_change by modulo). The draw k counter is per site and per process. Full integer and float ranges, no 256-seed limit. DUZ_KBZERO still forces listed k to 0. Earlier cells (#849 on cs.so afba/40fabb07, #856 on 578de5a4, kick draws on the default stream) stay valid because every draw is logged (DUZKICK/DUZKB), and the old streams were counter-indexed UTIL_SharedRandom draws. The FireBullets3 spread is NOT replaced: it stays on the per-command seed with the 256-seed limit, as the native game does.
Coverage (MEASURED, duel/rng-pin/sm-s1): m4a1 27 shots, range 7, cellseed 1: draws 4,5,7,5,3,0,4,1,6,3,1,6,0,2,1,0,4,3,5,4,6,5,1,3,0,0,5 (27 draws logged, 27 DUZKB lines); distinct values seen 0..7 (all 8). Seed 257 first four draws 3,6,7,4: different stream. This is a coverage check of 27 draws, not a uniformity test; the 1000-draw per range chi2/KS run is not done.

## 1. Seeded, logged, injected (the pattern: shared RNG with a rig counter, logged)
| site | what | pin | log |
|---|---|---|---|
| player.cpp 741 (TraceAttack) | head-kick z: punchangle.z = flDamage * draw(-1,1) | UTIL_SharedRandomFloat(0xD0000+n, -1, 1) under DUZ_DUEL | DUZKICK |
| weapons.cpp 765 (KickBack, REGAMEDLL_ADD branch, live; draws only when direction_change > 0) | recoil direction flip, 0 flips | UTIL_SharedRandomLong(0xD1000 + KBSEED*7919 + k, 0, direction_change); DUZ_KBZERO forces listed k to 0 | DUZKB (k, draw, range, weapon, site=765) |
| weapons.cpp 806 (KickBack non-ADD branch) | same, compiled out in this build | same pattern, never executed [R] | DUZKB site=806 |
| cbase.cpp 1341-1342 (FireBullets3, players) | spread x, y: two shared draws each, seed shared_rand+0..3 | engine-supplied per-command seed (usercmd random_seed); the rig overrides it per cell with the stream seed column (DUZ_SEED) | DUZFB (x, y, spread, dir) |
Both counter streams (DUZKICK 0xD0000+n, DUZKB 0xD1000+k) have period 256 draws [R].

## 2. Reachable in a duel, not seeded, no effect on pinned state (visual / sound only) [R]
These consume engine RNG state only. The engine RNG is independent of glSeed, so they do not move the pinned streams.
- Sounds and pitches: player.cpp 545 (Pain sound pick), 631 (DeathSound), weapons.cpp 489 (weapon drop pitch), 1604, 1610 (shotgun reload sound), client.cpp 3458, 3475, 3487, 3504 (night vision sounds), wpn_knife.cpp 349, 417, 463, 539, 651 (swing/hit sounds; 443 and 631 test RANDOM_LONG(0,1) > 1, never true).
- Decals and blood: cbase.cpp 920, 1151, 1462, 1561-1575 (TraceBleed noise and decals), weapons.cpp 141 (NOXREF), util.cpp 1090-1103 (blood vectors, decals).
- Brass: weapons.cpp 689-690 EjectBrassLate: RANDOM_FLOAT(100,150) up and RANDOM_FLOAT(50,70) right toss vectors, sent to clients as a message; no gameplay state [R].
- View-model animation picks: wpn_glock18.cpp 85 (Deploy: random draw anim, see below), 272 (Reload anim pick), 309 (WeaponIdle idle anim, RANDOM_FLOAT). Whether the picked animation changes any timing used by the weapon (deploy or reload time) is [U] and not measured; the glock cells so far record nextprimary/nextattack per tick and were r1 = r2 (n=2).
Note [U]: wpn_glock18.cpp 85 chooses between two DefaultDeploy calls (GLOCK18_DRAW and another); if the animation differs the deploy time may differ. Not checked.

## 3. Reachable, unseeded, AFFECTS gameplay state: must be pinned before use
- player.cpp 2957 (SetAnimation, HITGROUP_GENERIC flinch): RANDOM_LONG(0,1) picks head_flinch or gut_flinch. Not reached in cells so far (hit groups are head/chest/stomach/arm/leg; GENERIC is group 0). Quarantined: any cell with a GENERIC hit group must pin this draw first.
- animation.cpp 71, 88 (LookupActivity): random pick among sequences sharing an activity. Reached by SetAnimation paths that call LookupActivity (deaths, ACT_DIE_*), not by flinch (flinch uses LookupSequence by name) [R]. Only matters if the model has more than one sequence per activity [U].
- Death paths (lethal damage only; the cells use victim hp 9999): player.cpp 2499-2539 (Killed: death throw velocity, RANDOM_FLOAT(100..300) x forward and z), 2993, 3031 (SetAnimation death animation picks), 3070 (grenade throw direction pick), 3093 (crouch death pick), 584 (VecVelocityForDamage, NOXREF). Unreachable in non-lethal cells; quarantined for any kill cell.
- player.cpp 3286, 3288 (WaterMove drowning damage and gasp sound): only under water. Not in the arena [U, not checked on aim_duztec].
- Pickup and drop paths (quarantined, unseeded draws): weapons.cpp 489 (FallThink drop sound pitch only) and the weaponbox/armoury path. The armoury touch path (CArmoury::ArmouryTouch weapons.cpp ~2689) has no RANDOM call in the lines read; the weaponbox spawn on drop and the weapons.cpp 689-690 toss draws are brass only. Quarantine rule: no cell may include a drop or weapon-box spawn until the weaponbox spawn lines (CWeaponBox, weapons.cpp / player.cpp DropPlayerItem) are read for draws. [U]: that read is not done here.
- Fall damage (player.cpp ~5395-5430, m_flFallVelocity vs thresholds): no RANDOM call in these lines [R]; deterministic.
- Spread RANDOM path: cbase.cpp 1348-1349 (FireBullets3, non-player entity) and 1051-1052, 1197-1198 (FireBullets and FireBuckshots, non-player and shotguns): unreachable for player rifles and pistols; the buckshot path would use RANDOM_FLOAT for shotguns [U for shotguns, not in scope].
- Shield: cbase.cpp 1488, 1499, 1502, 1513 (HitShield: punchangle RANDOM_FLOAT): only with a shield, unreachable.

## 4. Not reachable in the duel setup [R]
- player.cpp 1743, 1793 (GiveDefaultItems random secondary/primary: only for career/random-weapon modes; the rig gives items with DUZ_GIVE*), 9796, 9869 (career tasks), 7050-7052 (CheatImpulseCommands), 5166 (geiger counter, HL only), client.cpp 1674, 1723, 1871, 2288 (random model, random team join, radio pick; the rig sets team and model), multiplay_gamerules.cpp 2274 (VIP skin), 2787 (OnRoundFreezeEnd RANDOM_LONG(0,3), pick radio line, no state [U]), 5137 (SelectDefaultTeam), 5444 (random defuser pick: no bomb on aim_duztec [U]).
- pm_shared: no RANDOM_ or UTIL_SharedRandom calls in regamedll/pm_shared/*.cpp [R, grep]. Movement is deterministic.

## 5. What a new cell must check
1. Is the hit group GENERIC? Then the flinch pick (player.cpp 2957) is unpinned.
2. Is it lethal, a drop, a pickup box spawn, or underwater? Then section 3 applies.
3. Does the run need more than 256 head kicks or KickBack draws? Then the pinned streams repeat.
4. Weapon: glock18 deploy/idle/reload animation picks (section 2) are not pinned; their timing effect is [U].
