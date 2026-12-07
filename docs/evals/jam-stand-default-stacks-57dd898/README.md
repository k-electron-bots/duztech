# Held stacks on the oracle Default profile, base main 57dd898 (+ the #642 harness commit), seeds 1-120

Main baseline: docs/evals/jam-stand-default-main-57dd898/main. retreat-593: bots/retreat 5968510 (main a3019af merged) + harness merge. follower-port: bots/polite (polite wait) + harness merge. Same sampler, FG=20, window t=30..150 s absolute. Aggregate with scripts/jam-stand-round-agg.py per directory.
These are paired-diagnostic against main; absolute oracle bars are not claimed until round length is in band (row 1.236).
stack-595: bots/ambush 0fee546 + harness merge.
