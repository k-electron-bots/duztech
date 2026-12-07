# Jam/stand on the oracle Default profile, main 57dd898 (code same as a3019af)

Sampler: packages/sim/test/jam-stand-sampler.test.ts, JAMSTAND=1 FG=20, seeds 1-120, window t=30..150 s absolute (not yet re-keyed by round start), 6T+6CT.
Profile: ORACLE_DEFAULT_PROFILE (skill .5, aggression .5, reaction 0.5 db = 0.4 s, attack delay 0, not legacy), from the rig BotProfile.db Default block (docs/bot-stall-oracle.md). Weapon mix off (WMIX unset). PJR lines carry round lengths (live start to roundEnd, censored at 150 s) and first-kill times per round.

`python3 scripts/jam-stand-round-agg.py 'docs/evals/jam-stand-default-main-57dd898/main/*.txt'` prints:

seeds 120 windows E 9976 N 20527
stand E 123/9976=0.0123 N 175/20527=0.0085 pooled 0.0098; jam E 34=0.0034 N 69=0.0034 pooled 0.0034
rounds 286 median 20.7 mean 22.9 min 9.8 max 58.4; first kill median 6.8 (n 351); open rounds 88; E share of windows 0.327

Retired: the legacy-profile baselines (docs/evals/jam-stand-main-8f2e19e, -49755fe, jam-stand-120-seeds-33a2053) used botThink(..., 0.5) = legacyProfile (reaction 0.35 s, old aim noise). They stay as recorded; do not compare them with these numbers. Retired 2026-12-06.
