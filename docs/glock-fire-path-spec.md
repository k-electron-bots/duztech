# Glock18 fire path: spec for the nextsecondary and shots-counter port

Status: WIP on sim/glock-fire-path. Source reads are of the reference bot-less game code (`wpn_glock18.cpp`, `weapons.cpp`). Labels: SOURCE-READ = read in the reference source; MEASURED = read from the committed 10 ms duel fixture (`packages/sim/test/fixtures/oracle/duel/p1-glock-v2/`, `f10-s{0,1,12345}-r1`).

## Defect 1: nextsecondary after a shot
- SOURCE-READ: `GLOCK18Fire` ends with `m_flNextPrimaryAttack = m_flNextSecondaryAttack = GetNextAttackDelay(flCycleTime)`, an assignment, on every shot (semi 0.15 s, burst 0.5 s).
- MEASURED: rig `nextsecondary` after the first shot is 0.14 at row 100 (all three seeds); the sim read 0.
- Port: weapon flag `shotSetsSecondary` (glock18): after a shot the sim sets `nextSecondaryTick = nextFireTick`. Burst follow-ups do not touch it (FireRemaining does not).

## Defect 2: shots counter on a held semi-auto
- SOURCE-READ: the semi branch runs `if (++m_iShotsFired > 1) return;` before the clip check and before any timer write. A held button therefore bumps the counter on every frame whose attack gate is open, with no shot. `ItemPostFrame` zeroes it for pistols when no fire button is down. Burst mode takes the other branch and leaves it alone.
- SOURCE-READ: for the glock nothing reads `m_iShotsFired` for spread or recoil (the KickBack call is a zero dummy; accuracy is the time-based `m_flAccuracy`).
- Port: `GunState.shotsFired` (weapon flag `shotsFiredMirror`). It is kept apart from `shots`, which drives the sim's spread and recoil model, so no spread or recoil behavior changes. The duel harness samples `shotsFired` for the `shots` column on weapons with the flag.

## Tests
`test/glock-fire-path.test.ts`: unit pins for both rules, plus a fixture check that `nextsecondary` and `shots` never exceed their bars on the shooter for the three 10 ms cells. Each flag has a mutant (flag removed turns the matching tests red); the whole change reverted turns 6 of 7 red.

## Out of scope here
Item 3 (hit-point distance), burst follow-up damage and hit group, accuracy after an empty clip, reload and nextattack. Each is its own change.

## 3b: falloff distance basis (WIP finding)
- SOURCE-READ: FireBullets3 uses `flCurrentDistance = tr.flFraction * flDistance` (cbase.cpp:1431-1432), the distance along the ray from the gun position to the hit point. The sim used origin to origin (game.ts, comment 'VERIFIED harness').
- MEASURED (10 ms duel fixture): chest hits at logged origin distance 570 give 18 on every hit but one, which gives 17. 25*0.75^(d/500) crosses 18 at d = 570.95, so the floor flips on a sub-unit change; origin to origin is always exactly 570.0 and can never read 17.
- Port: `od: h.dist` for every weapon (the buckshot case already used it).
- Result (10 ms cells): seed 0 victim has NO DIVERGENCE end to end; seed 1 victim health first exceed moves from row 1292 to row 1492, where the next defect is a hit-group difference on the same ray (sim head, rig arm).
- OPEN: one existing pin flips: test/glock-burst.test.ts 'victim at ~145u: round 1 ... (22)' reads 23 on the hit-point basis. That pin is on the origin-to-origin knife edge (25*0.75^(145/500) = 22.998). Not edited; needs the judge to say whether it was rig-measured on the hit-point distance.

## Burst follow-up damage (WIP)
- SOURCE-READ (weapons.cpp FireRemaining, glock branch): FireBullets3 with base GLOCK18_DAMAGE 25, spread 0.05, range modifier 0.9, penetration 1. Round 1 is GLOCK18Fire (range modifier 0.75).
- MEASURED raw damage: glock-core ladder-128-burst, follow-ups 24 at 119.2 u (25 x 0.9^(119.2/500) = 24.4); duel f10-s12345 t=210.77/.78, 22 at 559.727/559.725 u (22.22), DUZHITF from path 2. Both contradict base 18 (18 x 0.9^(559.7/500) = 16).
- Port: BURST_FOLLOWUP_DAMAGE 25 (was 18). Pins moved on the hit-point basis (list in the PR body): victim at ~145/260/333: round 1 22/21/20 became 23/21/20, follow-ups 17/17/16 became 24/23/23; two-body chain [17, 11] became [24, 17].
- The old base-18 fit ('17.0@145, 17.0@187, 16.0@333, 16.0@392', commit feb8ba1, #117) is STALE. Its logged condition is not recorded in the repo (the 12-03 captures are not committed; the test itself sets victim armor 0). I tried the armor path: sim armor ratio 0.525 gives 12 on raw 24, ratio 0.75 gives 18; neither reproduces 17,17,16,16 across the four distances. So I cannot show the old numbers were armored. Left open; needs the original capture condition from the builder lane.
- Hit group on the follow-up rays (sim stomach, rig arm) is a separate class, held for the hit-position log.

## Hit group diff, first look (test-only sim hit log; MEASURED sim side, rig side from path 2's relay of DUZHITF)
Sim hit log: `runDuel(...).hits` (row, attacker, victim, group, gun position, hit point, traveled distance), test-only, no src change.
Seed 12345, victim at (-1929.99,-987.99,-27.9688), gun position (-2499.99,-987.99,-10.9688) on both sides:
| row | rig end (x,y,z), group, dist | sim end (x,y,z), group, dist |
| 1076 | -1946.3582,-991.7089,-20.2155; arm; 553.6319 | -1946.2853,-991.7094,-20.2168; arm; 553.794 |
| 1077 | -1940.2627,-994.2563,-26.5497; arm; 559.727 | -1933.9782,-994.3267,-26.7246; stomach; 566.267 |
| 1078 | -1940.2651,-994.2563,-26.5496; arm; 559.725 | same as 1077 (stomach) |
Reading (INFERRED until the per-box dump agrees): the ray is the same and the gun position is identical. Row 1076 agrees on the group and the hit point to 0.07 u in x. On rows 1077/1078 the rig's hit lands in an arm box at x=-1940.26 (z 37.5 above the feet, 6.3 u to the side of the victim axis); the sim's ray passes that point without entering an arm box and enters the stomach box 6.3 u further along. So the sim's arm box does not contain the point (-1940.26,-994.26,-26.55), while the rig's does. That is a box-edge difference (lower z, or the lateral y extent, or the pose frame), not a ray-origin difference. Next: dump the sim's arm box in world coordinates for this pose and compare which face excludes the point.

## Items 5 and 4 (WIP)
- Item 5, nextattack (560 rows): the harness sampled only the deploy delay for the player m_flNextAttack column. DefaultReload sets m_pPlayer->m_flNextAttack = time + delay, and the rig column reads 2.19 right after a reload starts. The sim's reload timing was already right (clip, reserve and the reload end all match); the harness now samples max(deploy, reload end). Test-only, no src change.
- Item 4, accuracy (20 rows): SOURCE-READ GLOCK18Fire runs the accuracy ladder step and `m_flLastFire = time` before its `m_iClip <= 0` return, so an empty-clip click lowers accuracy. MEASURED row 1720 (f10-s0): 0.76387 -> 0.71850 at 0.16 s after the last shot; (0.325 - 0.16) * 0.275 = 0.045375. Fix: the dry-fire branch calls the same ladder step (src, gun.ts stepAccModel).
- Result at 10 ms: seed 0 has NO DIVERGENCE on both entities over all 2684/2984 rows and all compared columns. Seeds 1 and 12345 differ only on the hit-group rows (sim head or stomach, rig arm).

## Hit group diff, pose input (MEASURED sim side; rig side not logged yet)
The sim traces the victim's LIVE pose (liveBoxes: gait yaw, blend0/blend1, aim frame), not a fixed pose. In the 10 ms duel the victim (ent 2, idle, view yaw 180, pitch 0) sits at gait yaw 127.44, blend0 53, blend1 127, yawModifier 0 from row 0 to the last row (printed every 100 rows). It never moves toward the view yaw: StudioEstimateGait only sets yawModifier above 90 degrees of difference (3.5) or below 5 (0.05), and the difference here is 52.6, so the modifier stays 0 and the gait yaw is frozen at whatever the spawn left. 127.44 is the sim's spawn facing; the rig's victim gait yaw at its spawn is a different, unlogged number. The body is rotated by the gait yaw, so the arm boxes sit at a different place on each side. That fits the row-1077 miss (a 6.3 u lateral shift). It is a start-condition difference, not a hitbox dimension. INFERRED until the rig logs the victim's gait yaw and blends at the hit.
Ask for path 2: log the victim's m_flGaityaw (and pev->blending[0..1], pev->frame, pev->sequence) in DUZHITF and once at row 0.
