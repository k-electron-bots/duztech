# Why visible bots do not fire (oracle, per-frame, source control flow)

> **ARTIFACT-DERIVED**: the 76.1% F10 share and the off-target conclusion below were measured under a rig artifact (g_flBotCommandInterval = 0 froze the aim spring; see docs/oracle-f10-view-spring.md). The method stands and is reused for the stock 1.0/30.0 rerun, which supersedes the numbers.

Label: VERIFIED (measurement, committed logs) for the cause shares; the sub-split below is derived from the same logs.

Rig: ReGameDLL source commit 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks (`rig-hooks.patch.txt`, a diff of the working tree against that commit; includes the earlier DUZ_* hooks), FIXES+ADD+API, aim_duztec, 6T+6CT natural rounds, bot profile Default (skill 0.5), 4 runs (`run-stall.sh LOG aim_duztec 125` with DUZ_E=1 DUZ_STALL=1, ports 27021-27024), window t=30..150 s. cs.so md5 146913dc9cd0f7046ba765e6ff469362.

## New per-frame log DUZE (every frame, per alive bot with IsAttacking() or IsEnemyVisible(); hook `CCSBot::DuzDump`, cs_bot_weapon.cpp, called from game_shared/bot/bot.cpp:341)
`DUZE t id state disposition ignoreRemain reloading clipEmpty fireTs-now sinceAcquired attackDelay surpriseDelay reacquire-now shieldProt enemyId vis visParts yaw pitch att calls caller code onTarget aimTol range fired enemyX enemyY enemyZ retreatRemain ageLastCall` (field map in `fire-cause.py.txt`). `state` is the state-machine state (`m_state->GetName()`); Attack is the separate m_isAttacking override, so att=1 can show Hunt/Hide/MoveTo/Investigate. FireWeaponAtEnemy is instrumented at every exit (cs_bot_weapon.cpp): code 1 no enemy, 2 sniper not still, 3 m_fireWeaponTimestamp not elapsed, 4 attack delay, 5 surprise delay, 6 shield, 7 reloading, 8 clip empty, 9 not visible, 10 clear shot reached (onTarget and aimTolerance logged; 10 with onTarget <= aimTol is the "not on target" exit), 11 friend in line, 12 knife out of range, 13 primary, 14 secondary. `caller`: 1 = attack:244 (knife slash), 2 = attack:488, 3 = update:487 (IGNORE_ENEMIES hack). `calls` = calls since the previous DUZE line. FireWeaponAtEnemy runs about once per think (about 8 frames), so frames between calls carry the last call's code and its age (`ageLastCall`; a call older than 0.15 s counts as "no recent call"). Also logged: `DUZIGN` (IgnoreEnemies start with setter site: cs_bot_weapon.cpp:749, cs_bot_statemachine.cpp:267, cs_bot_attack.cpp:408, cs_bot_event.cpp:149) and `DUZRTS` (AttackState retreat timer start, cs_bot_attack.cpp:205). Fields not reachable: none; limits: lines exist only while att or vis, so visible-seconds are complete, non-visible attack frames are included only when att=1.

## Result (`fire-cause.py.txt`, `fire-cause.json`)
Episode definition as #646 (alive bot, maximal vis==1 run starting at a rising edge, window t=30..150): 397 episodes 1667.8 visible s. One cause per visible frame from the last FireWeaponAtEnemy call (or why none):
- 1268.8 s   76.1%  F10 clear shot, off target (onTarget<=aimTolerance)
- 124.7 s    7.5%  F13 fired primary
- 98.3 s    5.9%  F3 fireWeaponTimestamp not elapsed
- 71.2 s    4.3%  F7 reloading
- 42.7 s    2.6%  N1 no call: not in AttackState and disposition != IGNORE_ENEMIES (only callers: attack:244/488, update:487)
- 32.8 s    2.0%  N2 no call: AttackState reacquire timer not elapsed (attack.cpp:487)
- 17.1 s    1.0%  N3 no call: attack state, reacquire elapsed, between thinks / other
- 5.2 s    0.3%  F2 sniper not still
- 4.2 s    0.3%  F9 enemy not visible (cs_bot_weapon.cpp)
- 1.0 s    0.1%  F8 clip empty
- 0.9 s    0.1%  N4 no call: disposition IGNORE_ENEMIES, between thinks
- 0.8 s    0.0%  F5 surprise delay
- 0.1 s    0.0%  F1 no enemy

- 76 % of visible seconds end in the F10 "clear shot, not on target" exit: the gate chain before it passed (timestamp, attack delay, surprise delay, no shield, not reloading, clip not empty, enemy visible) and `onTarget > aimTolerance` failed (cs_bot_weapon.cpp onTarget/aimTolerance block). That exit is the single largest non-firing cause, not unexplained. Unexplained (N3 and F0 combined): about 1 %.
- Off-target frames (127k): median yaw error between view yaw and the aim spot 44 deg (tolerance median 4.6 deg), by range <400 u 58 deg, 400-799 u 35 deg, 800+ u 18 deg. The off-target frames split by (att, state-machine state, disposition): att=0 Hide disposition IGNORE_ENEMIES (the update:487 hack, bot retreating) 21.6 %; att=1 under InvestigateNoise 20.8 %, Hunt 20.2 %, MoveTo 11.3 %, Hide 8.2 %, Idle 8.1 %, Hide with disposition 1 6.6 %. The view is therefore not on the enemy aim spot while the enemy is visible; why the view is elsewhere (look-ahead of the path, noise look) is not logged here.
- Caveat: the FireWeaponAtEnemy exit cause is sampled once per bot think (about 8 frames); the frames between calls reuse the last call's cause for up to 0.15 s, so a cause can persist up to 0.15 s after the state that produced it changed.
