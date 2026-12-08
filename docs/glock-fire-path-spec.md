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
