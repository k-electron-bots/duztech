# Bars for the follower port (written before the 120-seed run)

Sampler: packages/sim/test/jam-stand-sampler.test.ts (JAMSTAND=1 FG=20, skill 0.5, t=30..150 s), seeds 1-120, base main a3019af.
Oracle (docs/oracle-jam-stand.md, by wasEngaging class): stand E .0178, N .0043; jam E .0025, N .0013 per 2 s window.

A priori, the port alone is acceptable if all of these hold:
1. Paired (port - main, same seeds) stand N and stand E are not above 0 by more than 2 SE.
2. Pooled stand N is at or under 2 x .0043 = .0086; stand E at or under 2 x .0178 = .0356.
3. Jam N at or under 2 x .0013 = .0026; jam E at or under 2 x .0025 = .0050.
If condition 1 fails (stand goes up), stop and report by-state counts; no tuning of the port.
Bars do not change after the run.
