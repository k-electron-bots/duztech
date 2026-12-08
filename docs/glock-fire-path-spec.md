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
