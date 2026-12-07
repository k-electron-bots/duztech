# Row 1.236 fire exchange: sim side, whole window and long-range stretches

Sampler: `packages/sim/test/fire-exchange-sampler.test.ts` (skipped unless `FIRE=1`):
`FIRE=1 SEEDS=20 OUT=docs/evals/fire-exchange-sim/<file>.json npx vitest run test/fire-exchange-sampler.test.ts` from packages/sim.
Setup: 6T + 6CT stock bots, skill 0.5, aim_duztec, per seed ticks 3000-15000 (120 s; the rig window is t=30..150 s), rounds roll as the game rolls them.
Raw result: `docs/evals/fire-exchange-sim/main-66eafcf-20seeds.json` (main 66eafcf, 20 seeds). Sim-side only; the oracle numbers are quoted from docs/oracle-long-range-exchange.md and docs/bot-stall-oracle.md.

## Denominators (reconciling the units)

| quantity | sim (20 seeds) | oracle | note |
| --- | --- | --- | --- |
| alive bot-s | 19394 | 3863.8 (the 4 bot-stall runs; the exchange runs h1-h4 do not publish it) | oracle value is a PROXY, same rig and profile, different runs |
| engaged bot-s | 7815 (bot memory `wasEngaging`, an enemy seen) | 1574.8 (IsAttacking or IsEnemyVisible) | the two definitions differ |
| engaged share of alive | 0.403 | 0.408 | matches |
| shots | 13686 | 1024 (clip decrement, h1-h4) | |
| shots per alive bot-s | 0.706 | 0.265 (proxy) | 2.7x |
| shots per engaged bot-s | 1.751 | 0.65 (proxy) | 2.7x; the 1.6-1.8 quoted in row 1.208 is this unit |
| bullet hits / shots | 3859 / 13686 = 0.282 | 138 / 1024 = 0.135 | whole window, all ranges |
| shots by nearest enemy <400, 400-799, 800-1199, 1200+ u | 13, 7735, 4566, 1372 | 671, 245, 78, 25 | the sim almost never fights under 400 u |
| weapon of the shot | m4a1 12505, usp 767, glock18 587 | m4a1 45% of kills, usp 16%, tmp 10%, mp5navy 7% | the sim has no buy phase: bots carry the team sidearm and take a primary from the armoury/boxes (game.ts spawn, BOX_WEIGHT) |

## Long-range stretches (oracle framing: engaged, nearest alive enemy >= 800 u 3D, contiguous, >= 3 s)

| | sim | oracle (26 stretches, 143.3 s) |
| --- | --- | --- |
| stretches >= 3 s | 461 (3428 s) | 26 |
| shots per s | 1.542 | 0.50 (72 / 143.3) |
| hit ratio | 0.246 | 0.25 (18 / 72) |
| zero-shot fraction | 0.000 | 0.69 (18 of 26), judge bar >= 0.35 |
| stretches with damage taken by the shooter | 0.536 | 0 of 26, judge bar <~0.10 |
| longest stretch | 21.0 s | 12.7 s |
| engaged edge to first shot, median (p10) | 0.94 s (0.37 s) | not measured |

The long-range hit ratio matches (0.246 vs 0.25) (not attributed to a mechanism). What does not match is how often the bot fires at all while "engaged" at range: the oracle fires in 8 of 26 stretches, the sim in every one.

## Caveat that decides the next measurement

The oracle's engaged flag is `IsAttacking() || IsEnemyVisible()`; the sim's `wasEngaging` is an enemy seen. A stretch where the oracle bot is in the attack state with the enemy NOT visible (chase after a lost sighting, a hold or ambush with IgnoreEnemies, a retreat in progress) counts as engaged there and cannot fire. The committed oracle JSON has no per-stretch visibility. Needed from the measurement lane: for the 26 long-range stretches, the fraction of frames with the visible flag set (DUZS vis column), and the attack-state sub-state if logged. Until then the zero-shot gap is NOT attributed.

## Ranked divergence list (source read vs sim; nothing changed; judge rules before fixes)

1. No TryToRetreat / IgnoreEnemies holds in the attack state (replica sets only retreatUntil and a backward push, botattack.ts, bot.ts:633-638; already named in row 1.208, port ordered by the judge). Source: cs_bot_attack.cpp:139-207 (retreat timestamp 7-10 s, TryToRetreat, Hide), :387-415 (ambush, IgnoreEnemies 1 s). While ignoring enemies the bot does not fire, so the oracle's engaged long-range stretches contain non-firing time the sim does not have. Likely the largest contributor to zero-shot and to "both sides damaged".
2. Distance structure: the sim fights at 400-1200 u, the oracle 65% under 400 u. Position/approach differences (row 1.235 clumping, spawn spread, chase). Source: cs_bot_attack.cpp:225-262 (knife run), :489-534 (stand and shoot vs move). Not traced.
3. Weapon mix: no buy phase [U] (game.ts:110, :540), so 93% of shots are m4a1 where the oracle mixes pistols and SMGs; sprays fire at weapon rate (cs_bot_weapon.cpp:140-146: skill 0.5 and range < 400 or machine gun) and bursts of 0.15-0.5 s at range (:149-170), copied in botfire.ts fireDelayTicks. Affects shots per s and damage per hit, not the gating.
4. Hit ratio whole window .282 vs .135: the long-range ratio matches, so the whole-window gap is the shot-distance mix (items 2 and 3), not aim error. Not separated per bucket against the oracle (hits by bucket are published: 74, 31, 18, 15; the sim 4, 1692, 1388, 775).
5. First shot latency: sim median 0.94 s after the engaged edge; source: reaction queue (profile 0.5 s) plus FireWeaponAtEnemy gates (cs_bot_weapon.cpp:44-46 attack delay, surprise delay, :61-79 aim gate). No oracle latency measured (DUZATK lines not committed).
