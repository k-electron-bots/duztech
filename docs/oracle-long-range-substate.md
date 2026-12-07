# Oracle long-range stretches: visible flag, attack state, first-shot latency

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

Same rig, runs and window as `docs/oracle-long-range-exchange.md` (12 bots, aim_duztec, h1-h4, t=30..150 s). Inputs are committed: `packages/sim/test/fixtures/oracle/bot-exchange/substate/window-h*.txt.gz` (rig log lines filtered to t=19..151 s, alive bots only, x/y/z zeroed; DUZS, DUZATK enter, DUZRET, DUZDMG). Scripts `lr-substate.py.txt` (per-stretch table) and `firstshot.py.txt` (first-shot latency); outputs `long-range-substate.json`, `first-shot.json`. The 26 stretches and 72 shots / 8 firing stretches reproduce the earlier doc exactly.

## Definitions (VERIFIED from the rig source, logs-only [R])
- DUZS columns: `t id team x y z dead hp armor att vis eid nid nd wid clip` (rig hook `game_shared/bot/bot.cpp:341`). `att` = `CCSBot::IsAttacking()`, `vis` = `IsEnemyVisible()`, `eid` = `GetEnemy()` entity index (0 none), `nid`/`nd` = nearest ALIVE enemy-team player by 3D origin distance, computed in that hook (loop over players j: skip self, dead, same team; keep the minimum `(q->pev->origin - p->pev->origin).Length()`).
- "Nearest alive enemy" bucket analyzer: the oracle analyzer is `main()` in `packages/sim/test/fixtures/oracle/bot-exchange/exchange.py.txt`, engagement predicate `eng(f)`: alive (`dead==0`) and (`att==1` or `vis==1`) and `nd>=800` (the DUZS nd column above); stretches break when the predicate fails or the frame gap is >= 0.1 s. Shots = clip decrement with the same weapon id between consecutive frames. Hit buckets in that doc use the DUZDMG attacker-victim distance instead.
- Attack sub-state: only what is logged. `DUZATK enter` (cs_bot_attack.cpp:140) marks each entry into AttackState (enemy, dist, crouchhold, dodge, coward, pinnedIn, outnum); `DUZRET` (cs_bot_attack.cpp:208) is each TryToRetreat call with kind pinned / coward / outnumbered. Hold/chase/ambush (IgnoreEnemies) are not logged, so they are NOT inferred here. `att=1` means the bot is inside AttackState (m_isAttacking).

## Long-range stretches (>= 3 s, 26 stretches, 143.3 s)
Duration-weighted fractions: all 26: vis 0.855, att 0.752, vis&att 0.607, vis-only 0.248, att-only 0.145. The 8 stretches that fired: vis 0.975, att 0.655. The 18 zero-shot stretches (83.0 s): vis 0.768, att 0.821, vis&att 0.590, vis-only 0.179, att-only 0.232.

The 18 zero-shot stretches (classes from the per-stretch vis and att fractions):
- A, enemy visible and attack state throughout (vis >= 0.9 and att >= 0.9): 5.
- B, enemy visible but not (fully) in attack state (vis >= 0.9, att < 0.9): 6.
- C, attack state with the enemy visible for much less of it (att >= 0.9, vis < 0.9): 7. These are attack state without a visible enemy for a large part of the stretch (e.g. h1 bot 8 vis 0.18, h4 bot 6 vis 0.14 and 0.34, h3 bot 6 vis 0.30), not standing in view.
- So the answer to "visible and not firing, or attack state without a visible enemy": both occur: 11 of 18 have the enemy visible >= 90 % of the time (A + B, 51.9 s), 7 of 18 are attack state with vis < 0.9 (31.0 s). 4 of the 18 had att < 0.5.
- The bot's current enemy is often not the nearest enemy: in 9 of the 18, `enemy == nearest` is true for < 50 % of frames, so the bot can be visible-to-something and attacking a different, farther or nearer, target than the nearest-distance bucket.
- DUZATK enters inside the zero-shot stretches mostly sit at the stretch start (0.01 s before the start), i.e. the stretch is the attack state entry; retreat calls (TryToRetreat) occur in 5 of the 18.

## First-shot latency, all engagements
Episode = alive bot, maximal run of `vis==1` frames starting at a visibility rising edge (previous frame vis 0), window t=30..150 s, all distances. Latency = time from the edge to the first clip decrement (same weapon id) before vis ends; no shot before vis ends = no shot (censored).
- 336 episodes; 100 fired (0.298), median latency 0.51 s (p25 0.10, p75 1.82). 20 episodes start at the window start (t <= 30.01 s) and are not true edges; excluding them: 316 episodes, 93 fired (0.294), median 0.51 s.
- By nearest-enemy distance at the edge (all episodes / fired / median latency of fired): < 400 u 122 / 46 / 0.72 s; 400-799 u 137 / 36 / 0.36 s; 800-1199 u 68 / 13 / 1.33 s; 1200+ u 9 / 5 / 1.08 s. Fired fraction: 0.377, 0.263, 0.191, 0.556.
- Episodes with vis >= 1 s: 225, of which 88 fired. Most short vis episodes (47 under 0.3 s) do not fire (4 fired).
- By attack flag at the edge (excl. window start): att=1 214 episodes, 60 fired, median 0.80 s; att=0 102 episodes, 33 fired, median 0.11 s.
- Caveats: the latency includes reloads, weapon switches and the shot gate; the first decrement also could be a shot at a different enemy than the one that became visible. Frame spacing is about 10 ms of game time per DUZS frame, the 10.28 ms audit caveat does not matter at this scale. The attack sub-state beyond att/entry/retreat is not logged.

## Per-stretch table
| run | bot | t0 | dur s | dist u | shots | vis | att | vis&att | vis only | att only | enemy=nearest | ATK enters | s since last enter | retreat calls | class (0-shot) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| h1 | 4 | 30.00 | 3.01 | 1101 | 7 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.00 | 0 | 2.23 | 0 | fired |
| h1 | 4 | 85.44 | 8.62 | 1097 | 12 | 0.95 | 0.66 | 0.61 | 0.34 | 0.05 | 0.36 | 2 | 0.01 | 0 | fired |
| h1 | 8 | 85.95 | 4.57 | 991 | 0 | 0.18 | 1.00 | 0.18 | 0.00 | 0.82 | 0.56 | 1 | 0.01 | 0 | C |
| h1 | 6 | 86.05 | 9.04 | 1054 | 1 | 0.92 | 0.88 | 0.80 | 0.12 | 0.08 | 0.42 | 1 | 0.01 | 1 | fired |
| h1 | 10 | 86.25 | 12.66 | 1029 | 5 | 0.97 | 0.75 | 0.72 | 0.25 | 0.03 | 0.41 | 1 | 0.01 | 1 | fired |
| h1 | 12 | 86.46 | 8.93 | 971 | 0 | 0.95 | 0.99 | 0.94 | 0.01 | 0.04 | 0.34 | 2 | 0.01 | 1 | A |
| h1 | 6 | 110.00 | 5.02 | 907 | 0 | 0.45 | 1.00 | 0.45 | 0.00 | 0.55 | 0.00 | 1 | 0.01 | 0 | C |
| h1 | 6 | 122.18 | 3.91 | 1031 | 0 | 1.00 | 0.80 | 0.80 | 0.20 | 0.00 | 0.00 | 0 | 2.26 | 1 | B |
| h2 | 11 | 75.22 | 5.11 | 987 | 0 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.90 | 1 | 0.01 | 0 | A |
| h3 | 2 | 130.41 | 5.59 | 837 | 0 | 1.00 | 0.00 | 0.00 | 1.00 | 0.00 | 0.08 | 0 | 13.53 | 0 | B |
| h3 | 6 | 132.87 | 3.37 | 885 | 0 | 0.30 | 1.00 | 0.30 | 0.00 | 0.70 | 1.00 | 1 | 0.01 | 0 | C |
| h4 | 6 | 44.09 | 4.35 | 808 | 0 | 0.14 | 1.00 | 0.14 | 0.00 | 0.86 | 0.00 | 1 | 0.01 | 0 | C |
| h4 | 2 | 50.14 | 5.95 | 866 | 0 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.00 | 1 | 0.0 | 0 | A |
| h4 | 12 | 50.24 | 5.85 | 869 | 12 | 1.00 | 0.00 | 0.00 | 1.00 | 0.00 | 0.20 | 0 | 8.11 | 0 | fired |
| h4 | 2 | 75.95 | 3.98 | 1157 | 0 | 1.00 | 0.26 | 0.26 | 0.74 | 0.00 | 0.95 | 0 | 7.32 | 1 | B |
| h4 | 4 | 75.95 | 4.51 | 1384 | 0 | 1.00 | 0.89 | 0.89 | 0.11 | 0.00 | 1.00 | 0 | 5.79 | 1 | B |
| h4 | 12 | 77.72 | 3.28 | 1024 | 0 | 1.00 | 0.47 | 0.47 | 0.53 | 0.00 | 0.97 | 1 | 17.55 | 0 | B |
| h4 | 6 | 84.37 | 3.69 | 930 | 0 | 0.34 | 1.00 | 0.34 | 0.00 | 0.66 | 1.00 | 0 | 5.91 | 1 | C |
| h4 | 6 | 96.70 | 5.78 | 997 | 0 | 0.49 | 1.00 | 0.49 | 0.00 | 0.51 | 1.00 | 1 | 0.01 | 0 | C |
| h4 | 4 | 97.16 | 4.26 | 1117 | 0 | 0.81 | 1.00 | 0.81 | 0.00 | 0.19 | 1.00 | 1 | 0.01 | 0 | C |
| h4 | 12 | 128.63 | 5.04 | 1121 | 5 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.00 | 1 | 0.01 | 0 | fired |
| h4 | 6 | 128.84 | 11.85 | 1215 | 28 | 1.00 | 0.71 | 0.71 | 0.29 | 0.00 | 0.30 | 1 | 0.01 | 1 | fired |
| h4 | 9 | 135.44 | 3.66 | 929 | 0 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.00 | 1 | 0.02 | 0 | A |
| h4 | 7 | 136.82 | 3.87 | 950 | 0 | 1.00 | 1.00 | 1.00 | 0.00 | 0.00 | 0.00 | 0 | 1.4 | 0 | A |
| h4 | 12 | 136.82 | 3.15 | 1040 | 0 | 1.00 | 0.00 | 0.00 | 1.00 | 0.00 | 0.32 | 0 | 8.2 | 0 | B |
| h4 | 12 | 140.91 | 4.29 | 1127 | 2 | 1.00 | 0.00 | 0.00 | 1.00 | 0.00 | 0.05 | 0 | 12.29 | 0 | fired |

Columns: vis / att / vis&att / vis only / att only are fractions of the stretch's frames; "enemy=nearest" is the fraction of frames where GetEnemy() equals the nearest alive enemy; "ATK enters" counts DUZATK enter lines for that bot from 0.5 s before the stretch start to its end; "s since last enter" is the time from the latest DUZATK enter before the start to the start.
