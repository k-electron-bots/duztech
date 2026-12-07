# Stock fall damage in r1-r8 (informational, no bar)

Label: VERIFIED-measured on rig build f14d86f6. Source: DUZDMG lines with `type=32` (DMG_FALL, TakeDamage as the oracle sees it, post-armor) in `stock-rerun/r{1..8}.duzdmg.txt.gz`; the 16 lines are listed in `stock-falls-output-r1-r8.txt`. Window: the whole 250 s of each run (DUZDMG is not windowed to t30..150, so it includes pre-t30 time), 12 bots per run, aim_duztec. Frequency is per 250 s run of 12 bots, not per alive bot-minute. Drowning (type 16384) is a deliberate-deviation area per Karim and is not reported; it appears in every run and is not a fall.

| run | falls | damage per fall (hp) |
|---|---|---|
| r1 | 4 | 23.9, 3.4, 36.5, 24.9 |
| r2 | 2 | 36.3, 1.8 |
| r3 | 3 | 1.4, 12.7, 12.1 |
| r4 | 1 | 21.8 |
| r5 | 0 | - |
| r6 | 1 | 45.1 |
| r7 | 3 | 2.5, 5.9, 15.2 |
| r8 | 2 | 44.8, 36.3 |

Pooled n=16 falls over 8 runs (0-4 per run, mean 2.0 per 250 s run of 12 bots). Damage per fall: mean 20.3, median 18.5, range 1.4-45.1. All fall hits log hitgroup 0. Damage is post-armor as TakeDamage sees it. Kevlar-for-all is a named exemption, so the sim must compare on the same post-armor basis, or pre-armor with the factor stated. Small n, one map: a frequency and size reference only. This counts DMG_FALL hits, it does not say which falls killed (victim hp before each hit is in the output file).
