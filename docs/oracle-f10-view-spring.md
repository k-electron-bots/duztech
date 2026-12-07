# F10 fire-cause split: the off-target view is a frozen aim spring (rig edit)

Label: VERIFIED (measurement, committed fixture + analyzer) for the shares; [S] for source reads; INFERRED for the blast radius. Fixture: `packages/sim/test/fixtures/oracle/wide-hook/r1.duze.txt` (#708); analyzer `f10-split.py.txt`; output `f10-split.json`. Build: base 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks, cs.so md5 90e54966540d25120bfa9c50fbd62d17, aim_duztec. One natural run, 12 bots: shares are 12-bot-cluster estimates with per-bot SEs (same caveat as #708).

## Reproduction of the #673 cause table on this run

Episode/cause machinery identical to `fire-cause.py.txt` (#673). 450.7 visible s, window t 30-150:
- F10 clear shot, off target: 336.2 s, 74.6% (#673: 76.1% of 1667.8 s across 4 runs)
- F3 fireWeaponTimestamp 36.7 s 8.1%; F13 fired 25.4 s 5.6%; F7 reloading 21.7 s 4.8%; N1 11.4 s 2.5%; N2 11.3 s 2.5%; rest under 1% each.

## F10 off-target split (32079 frames, judge taxonomy, definitions fixed before running)

| class | seconds | % of F10 | per-bot SE |
|---|---|---|---|
| frozen (aim active, desired angle on the spot, view static) | 314.9 | 93.7% | 0.5 pp |
| lagging (aim active, yaw error decreasing) | 0.2 | 0.06% | - |
| aim inactive | 0 | 0.0% | 0 |
| logging mismatch (recomputed onTarget disagrees > 0.02) | 0 | 0.0% | 0 |
| unexplained | 21.1 | 6.3% | 0.5 pp |

Unexplained is under the judge's 15% bar, and its composition is named: 1986 of 2012 frames are |m_lookYaw - spotYaw| > 2 deg sampling skew - m_lookYaw tracks the moving aim spot every Upkeep while the logged spotYaw is from the last FireWeaponAtEnemy call (up to 0.15 s stale); 13 frames are small view moves. Not a separate mechanism.

Hook validation (judge bar): the hook's spotYaw is Q_atan2 of the exact onTarget expression (toAimSpot = m_aimSpot - pev->origin, cs_bot_weapon.cpp:107-123). Recomputing onTarget = cos(v_angle.y - spotYaw) matches the logged onTarget within 0.02 on all 32079 frames (0 mismatches; 16 frames recompute on-target at the cos boundary). Median yaw error with the source's own aim-spot values: 34.2 deg this run (median tolerance 3.53 deg); by range <400 u 52.9, 400-799 u 46.7, 800+ u 16.4. #673's 44 deg median (<400 58, 400-799 35, 800+ 18) is the same quantity on different runs; it is not a cross-run constant because it measures a frozen view against moving enemies (mechanism below).

## Mechanism (cause of the oracle's off-aim view, named)

1. On F10 frames the desired look angle IS the aim spot: median |m_lookYaw - spotYaw| = 0.13 deg. Aiming is active on every F10 frame (aim inactive: 0). [VERIFIED]
2. The view does not follow: median |v_angle.y - m_lookYaw| = 34.09 deg, and m_lookYawVel = 0 on all 32079 F10 frames (nonzero count: 0). [VERIFIED]
3. Why: UpdateLookAngles integrates the angular spring with `deltaT = g_flBotCommandInterval` [S cs_bot_vision.cpp:67, spring :166-184]. The rig carries an uncommitted rig-only edit `g_flBotCommandInterval = 0.0f` ("DUZ: every server frame"; upstream value 1.0/30.0, "30 times per second, just like human clients") [S game_shared/bot/bot.h:34, diff against base 1f16a7f2]. With deltaT = 0 the spring never turns v_angle; the only writer left is the 1-deg snap branch [S cs_bot_vision.cpp:170-173], which fires when the moving aim spot sweeps past the frozen view.
4. The same edit also zeroes the skill>0.5 aim-lead term (m_aimSpot = vel * g_flBotCommandInterval * 3 + origin) [S cs_bot_update.cpp:51-57]; inactive at Default skill 0.5.

So the oracle's 74.6% F10 off-target share is produced by the rig's own g_flBotCommandInterval = 0 edit, not by retail behavior: with the upstream 1/30 s step the spring (stiffness 300, damping 30) converges in a fraction of a second.

## Blast radius (INFERRED, for main/judge decision)

Every natural-run oracle capture on this rig ran with this edit (it is uncommitted in the rig tree alongside the DUZ hooks; present in all cs.so builds used for natural runs): rows 1.243 (fire cause), 1.236 (fire exchange denominators), 1.237, and any v_angle-dependent behavior. NOT affected: driven replay captures (v_angle set from CSV: water-jump #677/#704, pose grids) and m_lookPitch/m_lookYaw measurements of the desired angle (#703 measures the desired pitch, which is set directly, not through the spring). Decision needed (not mine): restore 1.0/30.0 for natural runs and re-run the affected oracle baselines, or keep 0 and treat the frozen view as the accepted oracle. The sim-side F10 gap (6.2%, row 1.243) must be re-scored after that decision.
