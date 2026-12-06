# Bot retreat, pinned-down timer and crouch-hold in the reference

Same 12-bot setup as docs/bot-stall-oracle.md (6T+6CT stock ReGameDLL bots, Duz profiles = Default skill/aggression 0.5, aim_duztec, host_framerate 0.01, 4 new runs r1-r4, window t=30..150 s each, 480 s of 12-bot play in total). Events come from the bot's own AttackState (rig printf in states/cs_bot_attack.cpp, env DUZ_STALL): `DUZATK enter` at AttackState::OnEnter and `DUZRET` where the retreat check fires. Positions from the per-frame DUZS log. Fixtures: packages/sim/test/fixtures/oracle/bot-retreat/ (run-r*.events.txt full event lines, run-r*.decimated10.txt every 10th frame, retreat.py, standoff_ret.py, analyze.py, retreat-all.txt, standoff-ret.txt).

## Source (states/cs_bot_attack.cpp, cs_bot_statemachine.cpp)
- OnEnter: m_pinnedDownTimestamp = now + RANDOM(7, 10) s (line 56); m_isCoward = RANDOM(0,100) > 100*aggression (line 139); crouch-and-hold chance on entry 50% if the enemy is > 750 u away (crouchFarRange, line ~76) or the bot has a sniper rifle, else 20*(1-aggression)% = 10% here, and it only holds if a trace from the crouched origin to the enemy eye is clear (lines 70-107).
- OnUpdate retreat check (lines ~186-218): runs when m_retreatTimer is elapsed; fires if now > pinned timestamp ("pinned down"), or (outnumbered and coward), or (OutnumberedCount >= 2 and aggression < 1). It restarts m_retreatTimer with RANDOM(3, 15) s, then calls TryToRetreat().
- TryToRetreat (cs_bot_statemachine.cpp:257): FindNearbyRetreatSpot within 1000 u; if found: IgnoreEnemies(10 s), StandUp, Run, Hide(spot, holdTime RANDOM(3, 15) s).

## Measured, 4 runs pooled (336 attack entries)
Pinned-down timer: pinnedIn at entry min 7.00, median 8.36, max 9.98 s (matches 7-10). 67 pinned-down checks fired; delay from entry to the check median 8.39 s, min 7.12, max 14.79; check time minus the timestamp: median 0.07 s, max 5.62 s (the retreat timer blocked it in a few cases). So a bot stuck in one attack fires the retreat check at its 7-10 s timestamp.

Retreat checks and TryToRetreat result: pinned 67 (63 found a spot, 4 found none = 94%), coward 26 (26 found a spot), outnumbered 20 (20 found a spot). 109 successful retreats.

Does the bot move afterward (xy displacement from the retreat position, only counting frames where the bot is still alive), 109 successful retreats:
| after | n | median u | p10 | p90 | moved >= 100 u | under 20 u |
|---|---|---|---|---|---|---|
| 2 s | 107 | 96 | 13 | 320 | 50% | 18% |
| 5 s | 106 | 172 | 15 | 647 | 62% | 13% |
| 10 s | 94 | 230 | 22 | 775 | 72% | 9% |
About one in five retreats leaves the bot nearly where it was for 2 s and about 9% stay within 20 u for 10 s (the target spot can be very close, and Hide holds position 3-15 s).

Crouch-and-hold at attack entry: enemy farther than 750 u: 46 of 181 = 25.4%; 750 u or closer: 16 of 155 = 10.3% (the source gives 10% for aggression 0.5, matching). The far rate is below the 50% roll because the hold also needs a clear trace at crouch height (and the entry may re-enter an attack that already holds).

Standoffs (standoff = engaged stretch from the bot's own IsAttacking/IsEnemyVisible with a stationary bot and enemy >= 800 u, as in bot-stall-oracle.md): 52 long-range stretches pooled; 9 lasted 7 s or longer, and a retreat check fired in 7 of those 9 (a pinned-down one in 7); all 7 stretches of 10 s or longer had a retreat check inside. The longest long-range standoff was 20.2 s (r1). Non-long-range engaged stretches of 10 s or longer: 52, all with a check inside. Engaged stretches overall: median 2.0-6.1 s per run, max 17.4-29.4 s.

Per-run non-engaged longest stall per bot, median/max: r1 4.2/11.0, r2 5.0/12.8, r3 3.9/8.4, r4 5.1/11.8 s.

## Caveats
- Hit/miss, ignore-enemies effects and the Hide state were not logged; "moved after retreat" is net xy displacement at fixed delays from the check, and includes bots that die (excluded) or are pushed.
- The 7-10 s timestamp is reset on every attack entry; standoffs that last longer than 10 s in the reference contain re-entries or a retreat/hide cycle, not a stationary single attack.
- Profiles all have aggression 0.5, so coward is about 50% of entries and the third retreat clause (OutnumberedCount >= 2 and aggression < 1) is always on.
