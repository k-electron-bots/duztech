# Stock-rerun oracle baseline (rig, aim_duztec): natural bots at stock command interval 1/30

Label: MEASURED (raw logs committed), stock g_flBotCommandInterval = 1.0/30.0, stock think scheduler. D and the spring sanity trace below are marked OPEN. This supersedes the numbers in the ARTIFACT-DERIVED docs (see #710, #719).

## Builds (both recorded)
- Base: ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839 (FIXES+ADD+API), retail HLDS, map aim_duztec (bsp md5 d7acceed15d31d80285eb400c5ebc435).
- **ec626d33...** cs.so md5 `ec626d33a3cdebfbecc206d72be9184c` (from the md5sum at install time): old hook placement. Used for ONE run only: "old-hook r1" (cadence and DUZCMD only; NOT in any F10 pool). Its F10 numbers are not used because the onTarget inputs were logged at frame start (mismatch 32.9%).
- **f14d86f6...** cs.so md5 `f14d86f69e5c18639afce1e541eb74cc`: adds one additive logging line (DUZON, at the onTarget site, cs_bot_weapon.cpp after the `dz.spotPitch` assignment). New pass runs r1-r4 (4 x 220 s, sequential, one hlds) all use this build. Hook diff between the two builds is exactly that one line (`rig-diff-ec626d33.diff.txt` vs `rig-diff-f14d86f6.diff.txt`, 746 vs 747 lines, same 47 hunks).
- Both full md5s come from `md5sum` of the installed cs.so at install time (old 04:22 AM, new 05:28 AM, Dec 7); the old binary itself was overwritten, so only its md5 and `rig-diff-ec626d33.diff.txt` remain.

## Stock proof (judge condition 1/2/3)
- Think gate (bot.cpp:67): `DuzReplayInputOpen() || gpGlobals->time >= m_flNextBotThink`. DuzReplayInputOpen caches a real fopen of $DUZ_IN; run-stall.sh exports DUZ_IN=/nonexistent so it is false and the stock scheduler runs. Constants restored: bot.h:34 `g_flBotCommandInterval = 1.0/30.0`, bot.h:41 `g_flBotFullThinkInterval = 1.0/10.0`.
- Logging is from a StartFrame hook (client.cpp, DuzFrameLogAll), never from the think scheduler. Per-command DUZCMD (usercmd msec, buttons, view, origin), DUZFT frame times, DUZS per frame with think stamps (nt/nft/pcmd).
- Source pin: Update() is nested inside the Upkeep branch (bot.cpp:67-80), so every Update gap is a sum of Upkeep gaps.

## Scenario
- Map aim_duztec, 6 T + 6 CT stock bots added alternately 1 s apart from t~18 s (run-stall.sh), host_framerate 0.01, mp_freezetime 0, bot profile Default (BotProfile.db: Skill 50, Aggression 50, ReactionTime 0.5, AttackDelay 0.0, Teamwork 50; Duz1-5 templates empty). Which profile each bot received and bot_difficulty were not logged [U].
- Round-based, no respawn within a round; buy time, startmoney, mp_roundtime engine defaults [U]. In the old r1: round starts at game t 22.57, 47.86, 106.26, 161.20, 224.29 (rounds 25-63 s).
- Loadout: pistol at spawn (wid 17 Glock T, 16 USP CT), then the stock bot buy logic. Weapon enum is weapontype.h (16 USP, 17 Glock18, 22 M4A1, 28 AK47, 29 knife, 30 P90 ...).
- Window for all shares: game t 30..150 s. Each run 220 s after the last join (game t to ~250). Alive fraction (old r1) 60.8%.

## Cadence (VERIFIED, runs r1-r4, f14d86f6, 12 bots)
- Upkeep (think) gaps: 40 ms 85.3%, 50 ms 14.5% (156,076 gaps < 0.2 s). Not every frame.
- Update (full think) gaps: 120 ms 56.2%, 130 ms 43.1% (51,907 gaps < 0.5 s). Mean about 124-125 ms vs a flat 120 ms for a fixed 10 ms tick sim.
- Pin "Update gap is a sum of Upkeep gaps": 52,057 intervals checked, 24 off (0.05%); all at host hitches (frames up to 0.25-0.43 s) where every bot's gap lands at the same server time. Excluding hitch intervals the pin holds.
- DUZCMD msec (bot commands, 261,450): 41 ms 61.1%, 40 ms 23.3%, 42 ms 14.8%, 43 ms 0.3%, tails; mean 41.0 ms excluding 70 commands at 255 (ThrottledMsec clamp, bot.cpp:475-482; they occur in server-wide hitches).
- Frame grid (DUZFT, per run deduped): deltas about 10.0-10.1 ms (65%) and 20.0-20.1 ms (35%); mean 14.4-15.2 ms, sd 5.3-7.5 ms, p50 10.8-10.9 ms, p95 20.4-21.2 ms, max 0.25-0.43 s (hitches). Per-run details in `r*.cadence-analysis.txt`. A fixed 10 ms sim tick gives a deterministic 40 ms Upkeep vs stock 40 ms (85%) / 50 ms (15%): known tolerance row: stock Upkeep mean 41.4 ms vs sim 40 ms (3.4%); decision pending sim-vs-sim results (a fixed 10 ms tick cannot produce 50 ms gaps). Not an acceptance; parity to open a ledger row for it.

## F10 fire-cause, the stock baseline
Attribution code (exact, for the sim scorer): `f10_taxonomy.py.txt` here. Rules, stated once:
1. Episode: starts at a visible edge (first frame with vis=1, or a gap > 0.1 s); contiguous while vis=1 and consecutive DUZE rows < 0.1 s apart. Frame weight dt = next row time minus this row time (0.01 s for an episode's last frame). Window t 30..150.
2. Frame cause (the #673 machinery): if calls>0 on the frame, or lastCallAge <= 0.15 s and code != 0, then the cause is the code (10 splits into F10off when onTarget <= tolerance, F10on otherwise); else N1 (not attacking, disposition != IGNORE), N2 (attacking, reacquire wait), N3, N4.
3. JOIN BY LOG ORDER: DUZE rows are printed at StartFrame, up to 0.011 s after the FireWeaponAtEnemy call, so a DUZE row with calls>0 takes the DUZON line the bot printed since its previous DUZE row. Matching on the t string misses 16-22% of pairs.
4. Carry-to-parent: a frame with calls==0 inherits the class of the bot's last evaluation if within 0.15 s.
5. Cluster unit (run, bot); SE = sd / sqrt(n) over per-bot-run shares (n = 48).
**What the share means**: F10off is NOT a general time-off-target share. It is the time within 0.15 s after an Update whose evaluation found the view off the aim spot, about 7.6 carried frames per evaluation (6,581 F10off frames = 769 evaluation frames + 5,812 carried frames). It depends on the Update cadence (FireWeaponAtEnemy runs from the attack state's Update; INFERRED from the 120-130 ms spacing of calls, not source-traced).

### Superseded earlier numbers
Two interim reports (6:38 AM, 6:41 AM) joined DUZE to DUZON on the t string and gave different class shares (a 92% "noON" bucket, then a 15.6% unassigned bucket and a 16.2% bar miss). They were a join artifact (see rule 3 and Hook completeness) and are superseded by everything below; do not cite them in ledger text.

### Cause table (share of visible-enemy bot-time, pooled seconds 981.6 s; per bot-run mean +/- SE)
| cause | pooled | per bot-run |
|---|---|---|
| F3 fireWeaponTimestamp not elapsed | 40.3% | 39.9 +/- 1.0 |
| F13 fired primary | 35.1% | 35.9 +/- 0.8 |
| F10off | 9.7% | 10.7 +/- 0.8 |
| F7 reloading | 4.6% | |
| F6 shield | 2.4% | 1.7 +/- 0.7 |
| N1 | 2.3% | 2.5 +/- 0.6 |
| N2 | 2.2% | 2.2 +/- 0.3 |
| N3 | 2.2% | |
Per run F10off: r1 11.7%, r2 8.2%, r3 11.7%, r4 8.3%. Top four by rank: F3, F13, F10off, F7. Old-hook r1 (artifact) gave F10off 9.8% (same range).

### F10off taxonomy (judge's fixed definitions; tol = acos(logged aimTolerance), median 2.1 deg)
A aim inactive. B e_look > tol (desired off the spot). C e_look <= tol, e_view > tol, view moving toward desired. D e_look <= tol, e_view > tol, view static (settled-off). E recomputed onTarget disagrees with logged by > 0.02. U rest. e_look = |lookYaw - spotYaw|, e_view = |v_angle.y - lookYaw|, with v_angle and spot taken at the onTarget site (DUZON).
Shares of F10off seconds, carried frames inheriting the parent evaluation (pooled; r1 r2 r3 r4):
- A 0.0; E 0.0 (bar < 1%: pass)
- B 27.4 (22.7, 21.8, 31.9, 34.0)
- C 65.7 (67.7, 67.3, 66.1, 61.4)
- D 6.6 (9.6, 9.9, 1.2, 4.7): INFORMATIONAL, not a bar. Evaluated D frames n=50 pooled (r1 20, r2 19, r3 2, r4 9); carried D frames 387. D is OPEN: not traced separately; the cause (stuck stance, scoped sniper, freeze, FL_FROZEN gate) is not identified.
- U 0.3 (0.0, 0.5, 0.6, 0.0); unassigned (episode-start frames whose parent call precedes the visible edge) 0.17% (11 frames). U + unassigned 0.43% pooled (max 1.0% in a run) vs bar < 15%: pass.
Evaluated frames by class (pooled): C 507, B 210, D 50, U 2 (n = 769).

### View error at evaluations (|v_angle.y - spotYaw| at the onTarget site, median, F10off evaluations)
400-799 u: 13.5 deg (n=308); 800+: 14.0 deg (n=399); <400 u: 26.6 deg (n=62, thin; no bar). By run (400-799 / 800+ / <400 n): r1 16.8/16.3/18.4(10), r2 14.6/18.5/25.5(17), r3 16.3/9.8/37.8(7), r4 9.3/18.6/34.4(28).

### Hook completeness (84-frame question)
Every DUZE row with calls>0 and code 10 has exactly one DUZON line in log order (r1 412/412, r2 349/349; 2 rows per run have two). The code=10 ternary and the DUZON site share the same visibility/shield/reload/clip conditions in FireWeaponAtEnemy, so no early return separates them. The earlier "84 frames with calls>0 and no DUZON" were a timestamp-join artifact, not a hook defect.

## Rig logger defect
DUZS `nid`/`nd` ("nearest enemy") select the nearest DEAD enemy (the loop skips alive ones). Not used anywhere in this baseline; range to the bot's current enemy is computed from DUZS positions in cmdjoin.py.

## Open items
- D: informational n=50; not traced (judge: fold into any later pass, not a bar).
- One-approach spring sanity trace against cs_bot_vision.cpp:59: OPEN (next).
- Sim side scorer: pending (picker lane/judge); port `f10_taxonomy.py.txt` line for line and cross-check on `slice/` (bot 5, t 200-220 of r1: expected output `slice/expected-f10_taxonomy-T0_200-T1_220.json`; run with env T0=200 T1=220).
- #703 asks (per-episode water share, strict wl2 first-entry definition): not done (low priority, water demoted).

## Rig diff: all 47 hunks vs 1f16a7f2 (f14d86f6 build; full text `rig-diff-f14d86f6.diff.txt`)

Classification (judge ask): read from the diff text, `rig-diff-f14d86f6.diff.txt`. Result: no hunk changes bot behavior in the natural runs r1-r4. Run env (CORRECTED Dec 7 after re-reading run-stall.sh): DUZ_CMD, DUZ_E, DUZ_FT, DUZ_STATE, DUZ_WATER, DUZ_WET, DUZ_WSTART from rerun4.sh, plus DUZ_STALL=1 and DUZ_IN=/nonexistent set by run-stall.sh (no DUZ_TRACE, no DUZ_HIT). DUZ_STALL is ON (the DUZS, DUZDMG, DUZATK, DUZRSPOT, DUZRET lines in the logs come from it). DUZ_IN is SET but names no readable file, so DuzReplayInputOpen() is false and hunks 41 and 43 take the stock path; the one hunk that tests only getenv("DUZ_IN") is hunk 13 (below). Hunk 12 is a config default (equals the stock `bot_enable 1`). Hunks 41, 43 (and the MakeVectors line in 44) change behavior only when env DUZ_IN opens a readable replay file; they define the driven-replay fixtures, not the natural runs. Hunk 13 is the one behavior-affecting hunk active in natural runs: `CCSBotManager::MaintainBotQuota()` returns early whenever env DUZ_IN is set (any value). It skips the whole function: add/kick-to-quota branches, bot_join_delay and bot_join_after_player rules, and the REGAMEDLL_FIXES team-balance block (cs_bot_manager.cpp ~:965-985). Correct chain (judge, Dec 7): each console `bot_add_*` raises bot_quota by one (cs_bot_manager.cpp:859-863, isFromConsole), so after the 12 adds the operative stock quota is 12 and desired == occupied; the default of 0 (cs_bot_init.cpp:42) is not the operative value. The team-balance block then kicks a bot when, in the early-round window with mp_autoteambalance > 0 (default 1, game.cpp:38) and bot_join_team not T/CT, alive T > m_iNumCT + 1 (or alive CT > m_iNumTerrorist + 1), where m_iNumCT/m_iNumTerrorist are the team totals. Inertness from logs (`quota_inert.py.txt`, r1-r4, DUZS): 12 entities from the first all-present second (t 28-29) to the end, constant; team totals differ by at most 1 in every second (max |T-CT| = 1, 0 seconds with |T-CT| > 1; the alternating bot_add_t/bot_add_ct keeps joins within 1); no kick lines in any log (0 matches of 'kick'); the only disconnects are the server-shutdown ones at the end. Alive T <= T total <= CT total + 1, so `alive T > CT total + 1` can never hold (same for CT, since CT total <= T total), hence the kick branch could not fire with or without hunk 13. VERIFIED-measured (no kick in 4 runs) and arithmetic on the logged team totals; hunk 13 is named, inert by logged evidence. The rig is therefore stock for natural-run rows except this named hunk, which is shown inert. For replay fixtures the rig is stock plus the scripted input path, which is how those fixtures were always taken (labeled replay-driven).

| # | file | hunk (old) | class | reason |
|---|---|---|---|---|
| 1 | `regamedll/dlls/animating.cpp` | -27,6 | logging-only | DUZ_FRAMELOG printf in StudioFrameAdvance, env-gated, read-only |
| 2 | `regamedll/dlls/bot/cs_bot.cpp` | -742,8 | logging-only | DUZIGN printf (env DUZ_E) plus an extern for the call-site tag; IgnoreEnemies logic untouched |
| 3 | `regamedll/dlls/bot/cs_bot.cpp` | -872,6 | logging-only | defines the rig global g_duzCaller, no reader in game logic |
| 4 | `regamedll/dlls/bot/cs_bot.cpp` | -882,14 | logging-only | FindNearbyRetreatSpot: DUZ_STALL printfs; the count==0 early return is kept (now braced) and RANDOM_LONG(0,count-1) is still called once, only when count>0, so RNG draws and the result are unchanged |
| 5 | `regamedll/dlls/bot/cs_bot.h` | -85,6 | logging-only | friend decl and rig accessor/dump declarations |
| 6 | `regamedll/dlls/bot/cs_bot.h` | -343,6 | logging-only | friend decl and rig accessor/dump declarations |
| 7 | `regamedll/dlls/bot/cs_bot.h` | -1489,6 | logging-only | collector records the pre-occupancy spot list (m_preSpot/m_preCount, bounded by MAX_SPOTS) for the DUZRSPOT-PRE print only; the m_count/m_spot selection is untouched |
| 8 | `regamedll/dlls/bot/cs_bot.h` | -1509,6 | logging-only | collector records the pre-occupancy spot list (m_preSpot/m_preCount, bounded by MAX_SPOTS) for the DUZRSPOT-PRE print only; the m_count/m_spot selection is untouched |
| 9 | `regamedll/dlls/bot/cs_bot.h` | -1541,6 | logging-only | collector records the pre-occupancy spot list (m_preSpot/m_preCount, bounded by MAX_SPOTS) for the DUZRSPOT-PRE print only; the m_count/m_spot selection is untouched |
| 10 | `regamedll/dlls/bot/cs_bot_event.cpp` | -27,6 | logging-only | extern decl |
| 11 | `regamedll/dlls/bot/cs_bot_event.cpp` | -146,7 | logging-only | comma-expression sets g_duzIgnSite before the same IgnoreEnemies(1.0f) call; same argument, same order |
| 12 | `regamedll/dlls/bot/cs_bot_init.cpp` | -28,7 | config, not logic | bot_enable default 0 -> 1 in cs_bot_init.cpp. Equivalent to running stock with `bot_enable 1`; no code path changes. Same effect as the server cfg setting |
| 13 | `regamedll/dlls/bot/cs_bot_manager.cpp` | -881,6 | behavior-affecting, active in natural runs, inert by logged evidence | MaintainBotQuota() returns early when env DUZ_IN is set (any value; run-stall.sh sets DUZ_IN=/nonexistent). Skips quota add/kick, join rules and the team-balance kick block; see the paragraph above for the logged proof (12 entities constant, |T-CT| <= 1, 0 kicks) |
| 14 | `regamedll/dlls/bot/cs_bot_pathfind.cpp` | -1605,6 | logging-only | defines rig globals g_duzPathExit/Fallback/GoalArea |
| 15 | `regamedll/dlls/bot/cs_bot_pathfind.cpp` | -1648,6 | logging-only | ComputePath: one assignment of those rig globals, read only by DuzWetDump |
| 16 | `regamedll/dlls/bot/cs_bot_statemachine.cpp` | -27,6 | logging-only | extern decl |
| 17 | `regamedll/dlls/bot/cs_bot_statemachine.cpp` | -257,13 | logging-only | sets g_duzCaller; comma-expression sets g_duzIgnSite before the same IgnoreEnemies(10.0f) |
| 18 | `regamedll/dlls/bot/cs_bot_update.cpp` | -27,6 | logging-only | extern decl |
| 19 | `regamedll/dlls/bot/cs_bot_update.cpp` | -484,7 | logging-only | wraps the full-think FireWeaponAtEnemy call with g_duzFc = 3 / 0 (caller tag); call, condition and order unchanged |
| 20 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -30,11 | logging-only | DuzFx/DuzDump definitions; entry code in FireWeaponAtEnemy only writes rig struct fields (calls, caller, code, lastT) |
| 21 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -44,13 | logging-only | dz.code assignments along the existing branches (codes 1-9); no control-flow change |
| 22 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -74,6 | logging-only | records onTarget/tolerance/range/spot angles into the rig struct and prints DUZON; computes with Q_atan2 only, no game state written |
| 23 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -92,6 | logging-only | dz.code = 11/12 on the existing doAttack branch |
| 24 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -106,21 | logging-only | adds dz.code/dz.fired writes and braces around the single PrimaryAttack/SecondaryAttack statements; the RANDOM_FLOAT(0,100) knife draw and the call chosen are unchanged |
| 25 | `regamedll/dlls/bot/cs_bot_weapon.cpp` | -740,12 | logging-only | sets g_duzCaller; comma-expression sets g_duzIgnSite before IgnoreEnemies(10.0f); the FindNearbyRetreatSpot call is re-indented only |
| 26 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -27,6 | logging-only | extern decl |
| 27 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -137,6 | logging-only | DUZ_STALL printf at AttackState::OnEnter |
| 28 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -202,9 | logging-only | DUZRTS print after the unchanged m_retreatTimer.Start(RANDOM_FLOAT(3,15)); TryToRetreat() result stored in a local and tested by the same if (the DUZRET print is DUZ_STALL-gated and ON in r1-r4; it reads pEnemy->pev->origin, pEnemy non-null at that point; 39 DUZRET lines logged without a crash) |
| 29 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -239,7 | logging-only | g_duzFc = 1 around the Update-path FireWeaponAtEnemy call (cs_bot_attack.cpp:242 stock line); call unchanged |
| 30 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -399,10 | logging-only | sets g_duzCaller; comma-expression sets g_duzIgnSite before me->IgnoreEnemies(1.0f); FindNearbyRetreatSpot call re-indented only |
| 31 | `regamedll/dlls/bot/states/cs_bot_attack.cpp` | -482,7 | logging-only | g_duzFc = 2 around the FireWeaponAtEnemy call under the same `time > m_reacquireTimestamp` condition (braced) |
| 32 | `regamedll/dlls/cbase.cpp` | -1464,6 | logging-only | DUZ_TRACE printf in FireBullets3, read-only |
| 33 | `regamedll/dlls/client.cpp` | -3946,6 | logging-only | calls DuzFrameLogAll() once per StartFrame; read-only loops, env-gated per record type, no-op when a replay input file is open |
| 34 | `regamedll/dlls/observer.cpp` | -260,6 | logging-only | DUZOBS printf in Observer_HandleButtons (ungated but read-only: reads observer target and death timers) |
| 35 | `regamedll/dlls/player.cpp` | -696,6 | logging-only | DUZ_HIT printf at the top of TraceAttack (reads hitgroup, trace end, victim/attacker pose, weapon); no write to the hit or damage path |
| 36 | `regamedll/dlls/player.cpp` | -908,6 | logging-only | DUZ_STALL printf (DUZDMG) at TakeDamage, read-only, ON in r1-r4 |
| 37 | `regamedll/dlls/wpn_shared/wpn_knife.cpp` | -284,6 | logging-only | DUZ_TRACE printfs of the knife trace result (frac, hitgroup, ent, src/end); the trace itself is the stock call, no extra trace is issued |
| 38 | `regamedll/dlls/wpn_shared/wpn_knife.cpp` | -312,6 | logging-only | DUZ_TRACE printfs of the knife trace result (frac, hitgroup, ent, src/end); the trace itself is the stock call, no extra trace is issued |
| 39 | `regamedll/dlls/wpn_shared/wpn_knife.cpp` | -483,6 | logging-only | DUZ_TRACE printfs of the knife trace result (frac, hitgroup, ent, src/end); the trace itself is the stock call, no extra trace is issued |
| 40 | `regamedll/dlls/wpn_shared/wpn_knife.cpp` | -511,6 | logging-only | DUZ_TRACE printfs of the knife trace result (frac, hitgroup, ent, src/end); the trace itself is the stock call, no extra trace is issued |
| 41 | `regamedll/game_shared/bot/bot.cpp` | -64,7 | behavior-affecting, replay-only | think gate becomes `DuzReplayInputOpen() || time >= m_flNextBotThink`. DuzReplayInputOpen() is true only if env DUZ_IN names a readable file; unset or unreadable falls through to the stock gate. Inert in natural runs; replay runs think every frame by design |
| 42 | `regamedll/game_shared/bot/bot.cpp` | -254,6 | logging-only | adds the DUZ_IN-open check and DuzFrameLogAll (read-only per-frame logging); no stock code changed |
| 43 | `regamedll/game_shared/bot/bot.cpp` | -277,7 | behavior-affecting, replay-only | ExecuteCommand: the replay block (inputs from DUZ_IN, DUZ_SETPOS/GIVE/BUY/DROP/KILL* scenario hooks, passive-victim pin DUZ_V2_*) runs only when duzIn is open; the final `else if (!RunMimicCommand(...))` keeps the stock path. Env-gated logging blocks are read-only. Natural runs take the stock path unchanged |
| 44 | `regamedll/game_shared/bot/bot.cpp` | -295,7 | logging-only (natural); replay-only side effect | DUZCMD / replay CSV prints. One replay-only caveat: the DUZ_TRACE block calls UTIL_MakeVectors, which overwrites gpGlobals v_forward/v_right/v_up; it needs duzReplay && DUZ_TRACE, so it is off in natural runs and in captures that do not set DUZ_TRACE |
| 45 | `regamedll/game_shared/bot/bot.h` | -33,6 | logging-only | declarations and const accessors (DuzFwdBase, DuzNextThink, DuzNextFullThink, DuzPrevCmdTime, DuzRemain) |
| 46 | `regamedll/game_shared/bot/bot.h` | -115,6 | logging-only | declarations and const accessors (DuzFwdBase, DuzNextThink, DuzNextFullThink, DuzPrevCmdTime, DuzRemain) |
| 47 | `regamedll/game_shared/bot/bot_util.h` | -67,6 | logging-only | declarations and const accessors (DuzFwdBase, DuzNextThink, DuzNextFullThink, DuzPrevCmdTime, DuzRemain) |

## Fixtures (packages/sim/test/fixtures/oracle/stock-rerun/)
`r{1..4}.duze-duzon.txt.gz` (DUZE+DUZON lines), `r*.duzs.txt.gz`, `r*.duzft.txt.gz` (deduped frame times), `r*.duzst-ws.txt.gz` (DUZST/DUZWS/DUZWET), `r*.cmdjoin.csv.gz` (per bot per command: bot,cmd_idx,t,msec,buttons,forwardmove,sidemove,upmove,dead,team,enemy_visible,engaged,enemy_id,enemy_range,wid,weapon_class,round_idx; enemy_visible = CCSBot::IsEnemyVisible() flag, engaged = IsAttacking()), `r*.cadence-analysis.txt`, `f10-taxonomy.json`, `oldhook-r1-ec626d33.duzs-duzcmd.txt.gz` (old build, cadence/DUZCMD only), scripts `*.py.txt` (rename to run), rig diffs, `slice/`.

## Source trace of the FireWeaponAtEnemy callers [R]
FireWeaponAtEnemy is called from the attack Update path at cs_bot_attack.cpp:242 and :485 (AttackState::OnUpdate; rig hunks 29 and 31, caller tags 1 and 2) and from cs_bot_update.cpp:487 after the Upkeep block on the full-think path (hunk 19, tag 3). Source-read, not inferred. The per-frame DUZE `caller` column records which one fired.

## One-approach spring sanity trace (VERIFIED against source)
Run r2, bot 7, t 70.24-70.82, a 100+ degree attacking turn (lookYaw ~185, v_angle.y from 101.7). Trace: `stock-rerun/spring-trace-r2-bot7.txt` (DUZE rows; log values are rounded to 0.1 deg for v_angle).
- Stock spring [S] cs_bot_vision.cpp:57-218: attacking stiffness 300, damping 30, maxAccel 3000 (:67-80 region), deltaT = g_flBotCommandInterval = 1/30 (:59), snap tolerance 1.0 deg (:169-173). Pitch uses 2x stiffness (:197+), not checked here.
- Per Upkeep step the recomputed `vel += dt*clamp(300*d - 30*vel); v += dt*vel` from the previous logged state matches the logged next state: v_angle within 0.1 deg in all 14 steps (the log rounds v_angle to 0.1 deg, largest gap 0.100); yawVel is exact in 9 of 14 steps and within 2.0 deg/s in the rest (largest: 548.6 vs 550.6 at the maxAccel clamp, tail steps 1.1-1.7 from the rounded v_angle fed into 30*vel and 300*d). VERIFIED for the constants and update order.
- Behavior: peak yawVel 548.6 deg/s, overshoot to 189.6 vs lookYaw 184.7 (~4.9 deg), settle ~0.8 s; the wrapped-angle step (lookYaw 185 vs spotYaw -175) is handled by NormalizeAngle (:~166).
- Pooled check on r2 (all bots, t30-150, attacking, error > 5 deg): 485 predicted steps, median |v_angle error| 0.043 deg, p90 0.21, max 6.7; the outliers are steps where lookYaw changed between the logged state and the step. The rig runs the stock spring unmodified; the sim spring should reproduce it with deltaT = 1/30 per Upkeep (every ~40-50 ms), not per Update.
Limit: one approach on one run, as the judge asked; per-run e_view medians are in the table above.
