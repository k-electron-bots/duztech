# Sim-side fire-cause split (row 1.236, oracle counterpart: docs/oracle-visible-fire-cause.md, #673)

Sampler, not a gate: `FIRE_CAUSE=1 SEEDS=20 OUT=/tmp/fc.json npx vitest run test/fire-cause-sampler.test.ts` in packages/sim (skipped without FIRE_CAUSE). About 70 s for 20 seeds.

Definition: 6T+6CT, ORACLE_DEFAULT_PROFILE, ticks 3000-15000 per seed. Episode = maximal run of `wasEngaging` (visible and past the recognition wait) frames on an alive bot, starting at a rising edge (#646 definition). One cause per visible frame in the oracle's gate order: F13 fired, F3 fire timestamp not elapsed, F7 reloading, F8 clip empty, N2 reaction/attack-delay wait (the oracle's F4/F5 are folded in), F10 aim gate fails, else "other". Yaw error is the view yaw against the yaw to the enemy origin (proxy: the oracle uses the aim spot, a few degrees different). Off-target states are the sim's own proxy (retreating, chasing, fight), not the oracle's state-machine names.

Results (VERIFIED measurement of the sim; the comparison to the oracle is by definition, not a mechanism):
- main-e947e89.json: F3 78.1%, N2 9.4%, F10 6.2%, other 3.0%, fired 2.6%; median off-target error 7.9 deg (400-799 u 28, 800+ u 5.3; no sim frames under 400 u). Oracle: F10 76.1%, fired 7.5%, F3 5.9%, median 44 deg (58/35/18).
- work-look-spring-77423e1.json: the same with the UpdateLookAngles spring port (unmerged branch work/look-spring): F10 2.1%, median 3.3 deg. The spring moves the sim away from the oracle.
