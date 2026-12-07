# Bot stall and standoff distribution in the reference (ReGameDLL bots, aim_duztec)

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

## Setup
- 6 T + 6 CT stock ReGameDLL (FIXES+ADD+API) CS bots, no replay input, default cvars, freezetime 0, map aim_duztec, rig HLDS.
- 12 bots was blocked by config, not by a limit: the rig BotProfile.db only had profiles Duz1 and Duz2 (bot_add fails past 2) and run.sh used maxplayers 8. I added Duz3-Duz12 and maxplayers 16 (rig config only).
- Four runs (a1, a2, b1, b2: two ports, two sequential each), 155 s game time each at host_framerate 0.01 (dt about 0.0102 s). Analysis window t=30..150 s = 120 s = 12000 ticks equivalent (all 12 joined by about t=30). No seed control exists on the rig; bot RNG differs per run. Do not speed the rig with sys_ticrate: frames shrink to about 1 ms (an invalid first run was discarded).
- Per frame, per player (rig hook DUZ_STALL in bot.cpp): position, health, armor, and the bot's own CCSBot state: IsAttacking(), IsEnemyVisible(), GetEnemy(). Source for "engaged" is that state, not a custom ray: engaged = IsAttacking() || IsEnemyVisible().
- Fixtures: packages/sim/test/fixtures/oracle/bot-stall/ : run-{a1,a2,b1,b2}.decimated10.txt (every 10th frame, columns: t id team x y z dead hp armor attacking enemyVisible enemyId nearestEnemyId nearestDist), run-*.summary.txt, per-bot-longest-nonengaged.txt, analyze.py, run-stall.sh, stall-batch.sh. The summaries were computed on the full-rate logs (about 25 MB each, not committed); analyze.py on the decimated files gives coarser but similar numbers.

## Definitions (analyze.py)
- Stall: a stretch of alive frames where the bot stays within 20 u (xy) of the stretch's first position. Stretches break at death, respawn jumps and any frame gap.
- Non-engaged stall: every frame in the stretch has IsAttacking()=0 and IsEnemyVisible()=0.
- Engaged stretch: maximal run of frames with IsAttacking() or IsEnemyVisible(). Hit exchanged: the bot or its current enemy (GetEnemy) lost health or armor during the stretch.
- Long-range standoff: engaged stretch with median distance to its enemy >= 800 u and net displacement < 50 u.

## (a) Longest non-engaged stall per bot (window 120 s, s)
| run | median over bots | max |
|---|---|---|
| a1 | 4.93 | 28.37 |
| a2 | 6.31 | 10.58 |
| b1 | 3.19 | 10.48 |
| b2 | 3.56 | 15.81 |

Per-bot values are in per-bot-longest-nonengaged.txt. The single outlier is a1 bot 12, 28.37 s starting t=77.01 at (-2579, 32, -28), the west side of the arena (the same x as the plateau west void edge, at floor level z=-28, i.e. the pit). Everything else is under 16 s. Other long stalls sit at (-2650, ~20..30, -28), (-1904, y, -64..-220) and a few on the 260 u ledge near (-2580..-2400, 600..670, 260).

## (b) Engaged stretches and standoffs
| run | engaged stretches | engaged time / alive time | median s | p90 s | max s | engaged with no hit, fraction of alive bot-time |
|---|---|---|---|---|---|---|
| a1 | 78 | 0.434 | 4.0 | 15.3 | 20.5 | 0.157 |
| a2 | 66 | 0.374 | 5.4 | 14.1 | 32.0 | 0.032 |
| b1 | 66 | 0.446 | 3.3 | 13.6 | 21.7 | 0.130 |
| b2 | 45 | 0.385 | 5.2 | 16.9 | 26.8 | 0.054 |

Long-range standoffs (>= 800 u, moved < 50 u): a1 13 stretches, median 2.5 s, max 7.5 s; a2 10, median 3.4, max 9.9; b1 12, median 3.3, max 8.7; b2 8, median 3.0, max 16.9. Pooled, no long-range standoff in 4 runs x 120 s exceeded 17 s, and the median is about 3 s. For comparison the sim reports standoffs of 90-113 s on 9 of 16 seeds.

## Caveats
- Rounds barely end (1 to 3 Round_Start lines per 155 s), alive bot-time is 818-1177 s of a possible 1440 (bots die and wait for the next round), so the windows mix several life spans. Stretches break at death.
- Falls: several bots end up at z -64..-220 (the pit and lower floors) and stall there; the oracle has no kill floor (docs/plateau-lip-oracle.md), so these are legitimate positions.
- "Hit exchanged" uses a health or armor drop; it misses a miss shot and counts a hit from a third party on the bot.
- The 20 u threshold and the 800 u standoff range are my choices (judge asked for a stated threshold); different thresholds shift the numbers.
- Four runs only; no seed control.

## Bot profile values used (Duz1-Duz12)

Rig BotProfile.db (cstrike/BotProfile.db): a `Default` block, an empty `Template Base`, and twelve profiles `Base DuzN` (N = 1..12), all with an empty body. Per the parser (game_shared/bot/bot_profile.cpp:~210-275) every profile starts as a copy of Default, then inherits the template (empty), so all twelve have the Default values:

| attribute | file value | parsed value |
|---|---|---|
| Skill | 50 | m_skill 0.50 |
| Aggression | 50 | m_aggression 0.50 |
| ReactionTime | 0.5 | 0.5 s |
| AttackDelay | 0.0 | 0.0 s |
| Teamwork | 50 | 0.50 |
| WeaponPreference | none | none (bot picks by buy logic) |
| Cost | 0 | 0 |
| Difficulty | EASY+NORMAL+HARD+EXPERT | all four allowed |
| VoicePitch | 100 | 100 |
| Skin | 0 | 0 |

Per-bot random: m_prefersSilencer is set with probability 1/3 per bot at load under REGAMEDLL_FIXES (RANDOM_LONG(0,2)==2). Relevant cvars at default: bot_difficulty 0 (cs_bot_init.cpp:39), bot_quota set by bot_add, bot_allow_* all 1, bot_chatter normal, bot_deathmatch 0, bot_join_after_player 1, mp_freezetime 0, mp_roundtime default, mp_friendlyfire default.
