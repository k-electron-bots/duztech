# Sim-side fire-cause split (row 1.236; oracle counterpart: docs/oracle-visible-fire-cause.md, #673)

Sampler, not a gate: `FIRE_CAUSE=1 SEEDS=20 OUT=/tmp/fc.json npx vitest run test/fire-cause-sampler.test.ts` in packages/sim (skipped without FIRE_CAUSE). About 70 s for 20 seeds.

## Definition
6T+6CT, ORACLE_DEFAULT_PROFILE, ticks 3000-15000 per seed. Episode = maximal run of `wasEngaging` frames on an alive bot, starting at a rising edge (#646 shape). One cause per visible frame, in this order: F13 fired, F3 fire timestamp not elapsed, F7 reloading, F8 clip empty, N2 wait, F10 aim gate fails, else "other".

## Not like-for-like with the oracle yet (read before comparing numbers)
1. Visible. Sim "visible" is `wasEngaging`: the sim's engaged flag. The sim has no reaction queue, so it does not model the delay before the source's IsEnemyVisible turns on (SetEnemy at the queue yield, cs_bot_vision.cpp:1041-1092, cs_bot_update.cpp:342-408). The oracle's visible frames start after that wait; the sim's start at first sight. The sim cannot report queue-wait frames as a separate cause, because the queue does not exist ([U], reaction queue port is an enable condition). Shares are therefore not like-for-like until the sampler is rerun on the same definition after the queue port.
2. Yaw error. The sim error is the 2D yaw to the enemy origin, not the aim spot (aim offset, lead and part drop are left out). Treat the sim median error as a LOWER bound for the oracle-style error. Any bar (F10 share within 15 pp of 76.1%, median error within 2x of 44 deg) is scored after a same-definition rerun, not from these numbers.
3. Cause names. Oracle F4 (attack delay) and F5 (surprise delay) are folded into the sim's N2 (reaction plus attack delay wait; the sim stun is not split out). Oracle N1 (not in AttackState), N2 (reacquire timer, attack.cpp:487), N3 and N4 have no sim counterpart; the sim's "other (on target, no fire)" is not the oracle's "F10 on target, no attack issued". The sim off-target state labels (retreating, chasing, fight) are the sim's own proxies and do not map to the oracle's Hide/Hunt/MoveTo/InvestigateNoise.
4. The spring file below is not a main result.

## Results (measurement of the sim; the comparison to the oracle is by label only, not a mechanism)
- main-e947e89.json (main e947e89): F3 78.1%, N2 9.4%, F10 6.2%, other 3.0%, fired 2.6%; median off-target error 7.9 deg (400-799 u 28, 800+ u 5.3; no sim frames under 400 u). Oracle for reference (#673): F10 76.1%, fired 7.5%, F3 5.9%, median 44 deg (58/35/18).
- work-look-spring-77423e1.json: pre/post data of the UNMERGED UpdateLookAngles spring branch (work/look-spring), same seeds: F10 2.1%, median 3.3 deg. This is not a main result and not a bar score; it only shows the direction of that change. Not to be read against the oracle bars until the oracle-side split lands.
