# Sims-eval bug ledger

Found by full-match sim detectors (packages/evals/src/detectors.ts). One row per distinct bug. A row is closed only when a failing regression test exists and passes after the fix.

| # | Class | Seed / repro | Severity | Status | Fix | Test |
|---|-------|--------------|----------|--------|-----|------|
| L1 | drowned (agents walk off the rim into the trench, no swim in bot logic) | fuzz vs fuzz seeds 1-4 x 25000: 8-10 per match; BC vs BC 91-98% of deaths | high (dominant self-death) | CLOSED by judge ruling: harness artifact (trained and fuzz policies only; source bots show 0 drowned hits). Reopen on any source-bot hit. OBS v3 side probes remain | OBS v3 dropF/R/B/L | pending |
| L2 | fire-dead on usp (fuzz seed 1, agent 11, tick 4331) | n/a | closed: NOT a sim bug. A scope press on a silencer-capable gun toggles the silencer and the reference locks the trigger for toggleSeconds (usp 3.0 s); the fuzz agent pressed scope then fire. Detector fixed to honor the lock | detector fix | test: does not call a usp fire-dead during the reference silencer toggle lock |
| L3 | knife swing has no event (misses silent) | root-caused by implementer 10 | medium | fix PR in flight | melee events + client presentation | pending |
| L4a | void-fall, how the bot got off the plateau (4 hits traced) | seed 603 bot 1103 t2898; seed 851 bots 1101 t7429 and 1104 t42443; seed 352 bot 1103 t76998 | medium | 3 of 4: hit knockback (hp drop with a horizontal velocity jump of about 168 u/s) while the bot hops in place at the lip (x about -2670, z 243-265): knockback is source-faithful (1.130, ADR 0004), the hop at the lip is a bots-lane question. 1 of 4 (352): no impulse; the bot ducks and unducks near the lip with no input (z 224 to 241 unduck pop) and coasts at 56-65 u/s off the edge at (-1495,-1044): bots lane | none | bots lane |
| L4b | void: no kill floor | oracle docs/plateau-lip-oracle.md, plateau-lip/lip-void-west.*: no kill floor, no world bounds, sky below about z -350, free fall alive to z -45200 | none | CLOSED faithful (VERIFIED, judge confirmed): the sim never kills below the world either. An alive bot in the void for the rest of a round is faithful | none | n/a |
| L5 | action-stuck: bots with movement input and speed under 5 for 3 s | 6 of 6 hits traced have another alive bot in hull contact (nearest 32.0 to 40.9 u, speed about 0): seeds 351 t6380 (-1249,-448,0), 353 t34526 (-2690,-299,224), 603 t79313 (-1283,-676,32), 604 t42612 (-1250,-436,0), 851 t60570 (-2318,-1027,224), 851 t91006 (-2254,-1026,224). Same spots repeat in seeds 2001-2501 ((-1249,-445..-479,0), (-1378,-592,64), (-2690,-288,224)) | low-medium | bot pile/jam residual (botpile-tiebreak.test.ts, #554 471efbd), not a geometry wedge. Whether a jam ever resolves: duration check not yet done | none | bots lane |
| L6 | round never ends (open round over 30000 ticks): 33 of 67 seeds, baseline before any bots-lane fix | seeds 601, 104, 105, 351, 355, 606, 852 end states: 0 alive bot below the world, every alive bot engaged with an empty weapon in hand (clip 0, reserve left or pistol loaded) and no re-arm or reload; seed 851 mixed (one CT in the void, T bots empty) | medium | open, probable bot defect (engaged-forever lock: bots see each other at long range, burn clips, reload and re-arm gated on no enemy seen). Overlaps row 1.208 (oracle long-range standoffs max 16.9 s). Source read of the clip-empty, enemy-visible case still needed; no round-end rule is proposed (expiry ends nothing on this map, #542). New hunt detector: empty-held | none | bots lane |
| L7 | knife-hold-long (bots hold the knife 15 s with a loaded gun) | seed 103 tick 2099 | none | closed: oracle-faithful design. Bot safe time is 15 + 5 x aggression s after the freeze end and the knife stays out in it (botcamp.ts [R]). The detector threshold is now 22 s | detector threshold | n/a |

Note: the hunt harness (packages/evals/scripts/bot-hunt.ts) hands random primaries to about half the bots each round. That is a coverage device, not an oracle claim: nothing about the reference's loadouts or weapon frequency is asserted from hunt runs.

## Detector false positives (fixed in the detectors, not sim bugs)
- knife ammo sentinel -1 read as out-of-range
- semi-auto held fire counted as fire-dead (needs a release between shots)
- dead-body water drift counted as dead-moving (now displacement based)
- usp silencer toggle lock (3.0 s) and AWP refire/deploy counted as fire-dead (per-weapon window and toggle holdoff)

## Pre-flight checks to add
- Armoury pickup parity (judge row 1.178): m4a1 30-round grant matches the armoury ammo rule and pickup opportunity is the same on both games.
