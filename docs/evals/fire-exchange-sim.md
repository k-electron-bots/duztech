# Row 1.236 fire exchange: sim side

Sampler: `packages/sim/test/fire-exchange-sampler.test.ts` (skipped unless `FIRE=1`), from packages/sim:
`MAINSHA=<sha> [PROFILE=legacy] FIRE=1 SEEDS=20 OUT=<file>.json npx vitest run test/fire-exchange-sampler.test.ts`.

## Base and profile (read this first)

- Current table: main **8c5372b**, 20 seeds, 6T + 6CT, `ORACLE_DEFAULT_PROFILE` (the oracle Default block, #642), no buy phase [U], no WMIX, ticks 3000-15000 per seed (120 s; the rig window is t=30..150 s). Raw: `fire-exchange-sim/main-8c5372b-default-20seeds.json`.
- Same code with `PROFILE=legacy` (bare skill 0.5): `fire-exchange-sim/main-8c5372b-legacy-20seeds.json`. **Legacy profile, superseded baseline**, kept only so the earlier numbers can be compared.
- `fire-exchange-sim/main-66eafcf-20seeds.json` (first version of this doc, main 66eafcf, bare skill 0.5, coarser sampler): **legacy profile, superseded**. No number in this doc is taken from it.
- Oracle numbers come from docs/oracle-long-range-exchange.md, docs/bot-stall-oracle.md and #646 (the long-range sub-state doc, ledger note in #647). Oracle alive and engaged seconds are a proxy from the four bot-stall runs (alive 3863.8 s, engaged 1574.8 s).

## Definitions (same as the oracle analyzer)

- nd: nearest ALIVE enemy, 3D origin distance, any visibility (bot.cpp:341, exchange.py.txt main()).
- vis: sim `wasEngaging` (enemy visible and recognized). att: vis, or the fight is still on within FIGHT_GAP (20 ticks) of the last sighting, the stand-in for IsAttacking **[U]** (a replica stand-in, not the source flag). Engaged = att or vis. Long-range stretch: engaged, alive, nd >= 800 u, contiguous, >= 3 s.
- Episode: a visible rising edge on an alive bot after the window start; fired = first shot with the weapon held at the edge, censored where vis ends or the bot dies.

## Whole window, Default profile vs oracle

| quantity | sim (8c5372b, Default) | oracle |
| --- | --- | --- |
| alive / visible / attack-state bot-s | 19715 / 6388 / 6621 | 3863.8 / n.a. / 1574.8 (proxy) |
| attack state without visible, bot-s | 233 (3.5%) and 0 shots | vis fraction in long-range stretches 0.855, att 0.752 |
| shots | 12743 | 1024 |
| shots per alive bot-s | 0.646 | 0.265 (proxy) |
| bullet hit rate | 0.283 | 0.135 |
| shots by nd <400, 400-799, 800-1199, 1200+ | 0, 4962, 5388, 2393 | 671, 245, 78, 25 |
| share of shots under 400 u | 0.000 | 0.655; bar: within 2x of the oracle |
| hits by the same buckets | 0, 1167, 1486, 949 | 74, 31, 18, 15 |
| engaged long-range s per alive s | 0.222 (attack), 0.214 (vis) | 0.037 |

The distance gap is not a bucket artifact: the sim now uses the oracle's nd function. The sim never shoots under 400 u. Do not call 0.283 vs 0.135 an aim error until the hit rate is compared per bucket; the sim hit rate per bucket is 0.235 (400-799), 0.276 (800-1199), 0.397 (1200+), and the oracle's per-bucket hit counts are over different shot counts.

## Episodes (judge's bars)

| | sim Default | sim legacy (superseded) | oracle (#646) | bar |
| --- | --- | --- | --- | --- |
| visible episodes | 1748 | 1426 | | |
| fired fraction, all | 0.681 | 0.718 | 0.298 | .25-.35 |
| fired fraction, episodes >= 1 s | 0.914 (n 1187) | 0.912 (n 1027) | 0.39 | .30-.50 |
| first-shot latency p25 / median / p75 | 0.76 / 0.90 / 1.07 s | 0.77 / 0.94 / 1.17 s | median 0.51 s | median .3-.8 s |
| enemy == nearest among engaged frames | 0.314 | 0.392 | 0.399 | .30-.50 |

FAIL: fired fractions (2.3x the oracle all, 2.3x for >= 1 s) and median latency (0.90 s, above .8). PASS: enemy == nearest. The sim's bots with a visible enemy fire in two thirds of episodes where the oracle's fire in under a third. The fire gate with a visible enemy is the largest gap, as the judge ranked it from #646 (A+B 11 of 18 zero-shot stretches).

Long-range stretches (attack flag): 517 stretches, 3470 s, 1.959 shots/s, hit ratio 0.237, zero-shot 0.006, shooter damaged 0.555, longest 30.3 s. Oracle: 26 stretches, 0.50 shots/s, hit .25, zero-shot 18 of 26, shooter damaged 0 of 26. Bars: zero-shot >= .35 FAIL, shooter damaged < .10 FAIL, hit ratio .15-.35 PASS (0.237).

## The visible edge is not the same event (found after the first table)

Labels: the recognized-edge mapping below is source-derived, **[R]** (read from source, not VERIFIED against an oracle trace). The sim attack-state flag is **[U]**.

In the source the bot's visible flag turns on only when the reaction-delayed enemy queue yields the enemy (GetRecognizedEnemy, cs_bot_update.cpp:342, cs_bot_vision.cpp:1079-1100: attend index lags by ReactionTime), and then persists as a line-of-sight check on a persistent m_enemy (cs_bot_update.cpp:440-452). The sim's visible flag is raw first sight, and the reaction wait (`reacted`, bot.ts:620) sits after it. So the oracle's visible edge corresponds to the sim's edge plus reaction time. The same episode definition on the sim's recognized flag (visible and past reaction time + attack delay since first sight), Default profile, 20 seeds:

| | sim, raw-sight edge | sim, recognized edge | oracle (#646) | bar |
| --- | --- | --- | --- | --- |
| episodes | 1748 | 1462 | | |
| fired fraction, all | 0.681 | 0.866 | 0.298 | .25-.35 |
| fired fraction, >= 1 s | 0.914 | 0.975 (n 1104) | 0.39 | .30-.50 |
| first-shot latency p25 / median / p75 | 0.76 / 0.90 / 1.07 s | 0.36 / 0.50 / 0.68 s | median 0.51 s | median .3-.8 s |

On the recognized edge the latency matches the oracle (median 0.50 vs 0.51) and passes, so the earlier "latency too slow" is an edge-definition artifact, not a fire-gate fault. The fired-fraction gap is not: the sim fires in 87% of recognized episodes (98% at >= 1 s), the oracle in 30% (39%). The oracle bot holds line of sight to its recognized enemy for long stretches without firing; the sim does not have those stretches. So the open question is what holds the oracle's fire while IsEnemyVisible (TryToRetreat / IgnoreEnemies, aim not yet on target after a view turn, a persistent m_enemy that is not the nearest or not in the fire cone), not first-shot delay. Ranked list item 2 is withdrawn accordingly.

## What visible sim bots are doing (visible bot-s, 6388)

First matching class per visible tick, in this order. `aimGate(approx)` recomputes the aim gate from the view yaw after the tick against the bot's current target, so it is an approximation.

| class | Default s | share | legacy s (superseded) | share |
| --- | --- | --- | --- | --- |
| fireDelay (wait set by the last shot, cs_bot_weapon.cpp:119-171) | 3384 | 53.0% | 2739 | 35.0% |
| retreat (retreatUntil) | 993 | 15.5% | 2209 | 28.3% |
| reloading | 512 | 8.0% | 655 | 8.4% |
| reactionWait (reaction + attack delay) | 503 | 7.9% | 356 | 4.6% |
| ambush | 481 | 7.5% | 352 | 4.5% |
| aimGate (approx) | 300 | 4.7% | 1272 | 16.3% |
| firing (ticks with a shot) | 130 | 2.0% | 139 | 1.8% |
| other / clipEmpty / knifeOut | 48 / 35 / 2 | 1.3% | 54 / 40 / 0 | 1.2% |

- fireDelay is mostly the normal spacing between shots of a firing bot, not withheld fire. It is not comparable to the oracle's 61% non-firing seconds until split into spacing after a shot and waiting for the first shot.
- The earlier "otherNotFiring 1258 (16%)" in the legacy run is the aim gate: 1272 s by the approximate recomputation, 4.7% under the Default profile (the Default profile aims better).
- Retreat: legacy 28% of visible seconds, Default 15.5%. Retreat starts (retreatUntil set while not already set): 343 in 6388 visible s = 0.054 per visible s (legacy 551, 0.071). Oracle DUZRET: 115 calls in 4 runs over 1574.8 engaged s = 0.073 per engaged s (proxy; the oracle's denominator includes attack-without-vis). Rates are the same order. The sim's retreats last about 2.9 s each in visible time; the oracle's TryToRetreat condition (pinned, coward, outnumbered) is not checked here.

## Ranked divergence list (replaces the earlier list; nothing changed in the sim)

1. Fire gate with a visible enemy (largest). Oracle 29.8% of visible episodes fire (39% for >= 1 s), sim 68% (91%). Candidate gates to port are listed in the next section.
2. First-shot latency: matches on the recognized edge (0.50 vs 0.51 s); the raw-edge 0.90 s is a definition artifact (section above).
3. Distance structure: 0 shots under 400 u vs oracle 65%. Approach logic (stand or move in cs_bot_attack.cpp), spawn and route spread (1.235).
4. Retreat and ambush holds: start rates comparable, not yet matched on conditions.
5. Weapon mix: no buy phase [U]; 93% of shots are m4a1 under legacy. Affects spacing and damage, not gating.
6. Target selection matches (enemy == nearest 0.31-0.39 vs 0.399).
