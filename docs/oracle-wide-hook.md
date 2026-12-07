# Wide-hook natural capture (rig, aim_duztec)

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

Label: MEASURED-UNDER-ARTIFACT (was VERIFIED; measurement, committed fixtures). Rig: ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks, cs.so md5 90e54966540d25120bfa9c50fbd62d17, map aim_duztec (bsp md5 d7acceed15d31d80285eb400c5ebc435). One natural run r1: 12 stock ReGameDLL bots (6 T + 6 CT, Default skill), `run-stall.sh /tmp/stall-wide-r1.log "" 220` with `DUZ_E=1 DUZ_STATE=1 DUZ_WSTART=1 DUZ_WATER=1 DUZ_WET=1 RTO=900`; 220 game-seconds requested, capture spans t 28.47-250.93 wall-seconds of server time (hook text in `duz-wide-hook.txt`). All bots stock: every capture's weapon state is recorded by DUZWS (round-start weapon per player).

Scope note: per owner steer the wet-entry diagnosis and the oracle water-pitch sim comparison are dropped. DUZWET lines are kept raw in `r1.duzwet.txt` (34 lines) with no analysis. The per-bot-second state column (DUZST) is kept for the F10 fire-cause split.

## Fixtures (packages/sim/test/fixtures/oracle/wide-hook/)

- `r1.duze.txt` (75103 rows): per-frame fire-decision dump, 44 tokens. Fields: t, id, state, disposition, ignoreEnemiesRemain, reloading, clipEmpty, fireWeaponTs-t, timeSinceAcquiredEnemy, attackDelay, surpriseDelay, reacquireTs-t, shieldProtected, eid, vis, visibleEnemyParts, v_angle.y, v_angle.x, attacking, calls, caller, code, onT, tol, range, fired, ex, ey, ez, retreatRemain, t-lastFireCall, isAimingAtEnemy, lookYaw, lookPitch, spotYaw, spotPitch, enemyValid, timeSinceLastSaw, lookPriority, lookDuration, lookAge, lookYawVel, lookPitchVel. spotYaw/spotPitch are Q_atan2 of the exact onTarget expression (toAimSpot = m_aimSpot - pev->origin, cs_bot_weapon.cpp onTarget site), not recomputed. Feeds the F10 fire-cause split (aim inactive / aim active but lagging / logging mismatch) and the 44-deg median reproduction check.
- `r1.duzrsp.txt` (78 call pairs): FindNearbyRetreatSpot pre-filter candidate list (DUZRSPOT-PRE: spot area ids in collection order, after the 3D range check, before occupied/visible/closest filters) paired with the post-filter kept list (DUZRSPOT). Callers: retreat 55, ambush 17, reload 6. Feeds #680/#593.
- `r1.duzst.txt` (2370 rows): alive-bot state samples, one row per bot per 50 ticks, t 30.01-149.50. Fields: t, id, bucket, rawState, task. Bucket = engaged (IsAttacking) / hide / camp / hunt / other (from raw state name). Buckets: engaged 657, hide 648, hunt 622, other 443. Raw states: Hunt 793, Hide 789, InvestigateNoise 503, MoveTo 122, Idle 97, Buy 66. Feeds the #593 engaged/Hide share and the fire-cause split.
- `r1.duzws.txt` (57 rows): weapon id per player at the round-start frame (phase 1) and again at +2.0 s (phase 2). Fields: t, id, phase, deadflag, wid. Phase 1: 18x wid 17 (USP), 16x wid 16 (glock), 1x none; phase 2: 11x USP, 10x glock, 1x none. No scout/awp/sg550/g3sg1 carriers at round start in this run (stock pistols only).
- `r1.duzwet.txt` (34 rows, raw only): wet-entry transitions with goal/path context (per-entry goal kind, ComputePath exit, unreachable-goal fallback flag, last known area). No analysis (scope cut).
- `duz-wide-hook.txt`: the rig-only hook source for every line format above (file:line in the rig tree).

## Notes

DUZE state distribution: Hide 32563, InvestigateNoise 14701, Hunt 12319, MoveTo 7978, Idle 7542 rows. DUZRSPOT-PRE pre-filter counts: 7 calls with n=0 (range 200 ambush calls near the pit), median n=21 at range 1000. The F10 fire-cause split and the hit-group parity sweep are the next captures and get their own fixtures/PRs; this PR is capture + fixture inventory only.

## Judge-required notes (added before merge)

1. Clustering: this is a single run, 12 bots, one map. All shares below are 12-bot-cluster estimates, not per-frame independent samples. SEs are computed across per-bot shares (sd of the 12 per-bot shares / sqrt(12)):
   - engaged 27.7% pooled (657/2370), SE 5.7 pp (per-bot range 0.0-52.5)
   - hide 27.3% pooled (648/2370), SE 3.0 pp (range 6.5-39.1)
   - hunt 26.2% pooled (622/2370), SE 3.9 pp (range 3.4-44.7)
   - other 18.7% pooled (443/2370), SE 6.0 pp (range 3.5-73.2)
2. DUZST oracle bucket shares: hide 648/2370 = 27.3%, engaged 657/2370 = 27.7%, camp 0.0% (no camp samples; bots carry stock pistols only all run, per DUZWS).
3. DUZE rows are not time-uniform (the hook prints only for bots in combat-relevant states and rates vary by state), so DUZE row shares are NOT state shares. Use DUZST for state shares; DUZE is the per-frame fire-decision record only.
