# Sim jam/stand baseline, origin/main 8f2e19e

Sampler: packages/sim/test/jam-stand-sampler.test.ts (opt-in, JAMSTAND=1). Predicate: docs/oracle-jam-stand.md. Seeds 1-60, skill 0.5, 6T+6CT, window t=30..150 s, FG=20 for the attack-flag class, RANGE=1,30 and RANGE=31,60 (two runs). Per-seed counts: the two .txt files here (files m3-*.txt; columns: jamE/jamN/standE/standN by wasEngaging, wE/wN windows, A/B classes by the attack flag, perN state tags). Aggregate: `python3 scripts/jam-stand-agg.py DIR DIR`.

Result (events / windows = rate), wasEngaging classes:
- stand E 115/6912 = .0166, stand N 72/7202 = .0100, pooled stand 187/14114 = .0132
- jam E 21/6912 = .0030, jam N 25/7202 = .0035, pooled jam 46/14114 = .0033

Oracle (docs/oracle-jam-stand.md): stand E .0178 N .0043 pooled .0088; jam E .0025 N .0013 pooled .0017.
Event counts are small; jam rates have wide uncertainty. This is a measurement of the sim, not a live-reference measurement of the oracle.

Bias note: the sim window starts at game start (includes the first-round freeze and a fresh spawn). The oracle windows come after a join restart. This may bias the non-engaged rates slightly. The sampler measures the sim only.
