# Stock reload share per weapon class and weapon (r1-r8)

Script `packages/sim/test/fixtures/oracle/stock-rerun/reload-share/reload_share.py.txt` (imports `read_rows`, class map and the RELOAD table from `../fire-rate/fire_rate.py`; copy both without `.txt`). Output `reload_share.out.txt`, `reload_share.json`. MEASURED clip rises; reload durations are constants [S].

## Definition
reload share = (clip rises x reload duration) / active-weapon alive seconds, per class or weapon. Alive seconds count only after the bot first moves in that life, rows deduped by (id,t), dt<=50 ms, same weapon on both rows (same rules as the fire-rate doc). A reload = the clip rises between consecutive rows on the same weapon, so only COMPLETED reloads are counted (a reload cut by a weapon switch or death is missed: small undercount, not measured). Reload durations [S] (s): m4a1 3.05, ak47 2.45, glock18 2.2, usp 2.7, mac10 3.15, mp5navy 2.63, p90 3.3, tmp 2.12, ump45 3.5, famas 3.3, galil 2.45, deagle 2.2. Cells with under 1 active min are shown as `na`. Shotguns reload per shell (clip +1, 0.55 s each) and are reported for completeness only. Pooled values are descriptive; judge retired pooled reload share for pass/fail, so compare per class/weapon per run.

## Rifle and pistol, per run: share % [n reloads, active min]
| run | rifle | m4a1 | pistol (all) | glock18 (T) | usp (CT) |
|---|---|---|---|---|---|
| r1 | 7.1 [9, 6.2] | 5.7 [5, 4.4] | 9.2 [11, 4.8] | 6.8 [3, 1.6] | 8.7 [5, 2.6] |
| r2 | 6.3 [9, 7.0] | 6.7 [6, 4.6] | 8.5 [9, 4.6] | 4.5 [2, 1.6] | 10.8 [7, 2.9] |
| r3 | 5.2 [11, 10.4] | 5.7 [8, 7.1] | 8.1 [11, 5.7] | 6.6 [4, 2.2] | 9.5 [7, 3.3] |
| r4 | 4.6 [7, 6.8] | 5.3 [2, 1.9] | 8.6 [13, 6.2] | 5.9 [6, 3.7] | 12.9 [7, 2.4] |
| r5 | 6.8 [8, 5.5] | 8.9 [5, 2.8] | 10.7 [13, 5.5] | 0.0 [0, 1.6] | 15.2 [13, 3.8] |
| r6 | 4.3 [4, 4.7] | 4.7 [4, 4.4] | 9.2 [16, 7.3] | 4.5 [4, 3.3] | 12.1 [10, 3.7] |
| r7 | 7.3 [4, 2.9] | na [1, 0.8] | 8.5 [13, 6.3] | 8.1 [6, 2.7] | 8.8 [7, 3.6] |
| r8 | 6.1 [7, 5.7] | 5.5 [3, 2.8] | 7.7 [13, 7.1] | 4.7 [2, 1.6] | 7.8 [8, 4.6] |
| pooled (descr.) | 5.8 [59, 49.2] | 6.0 [34, 28.8] | 8.8 [99, 47.5] | 5.4 [27, 18.3] | 10.7 [64, 27.0] |
| per-run range, sd | 4.3-7.3, 1.1 | 4.7-8.9, 1.3 (7 runs) | 7.7-10.7, 0.9 | 0.0-8.1, 2.3 | 7.8-15.2, 2.3 |

Other classes (smg per run 2.6-11.1, pooled 8.3% [99 reloads, 57.5 min]) and per-weapon rows (mac10, mp5navy, tmp, p90, ump45, famas, galil, ak47, shotgun) are in `reload_share.out.txt`. Small cells (n reloads under 10 per run) have wide sampling error: one reload moves a 3-5 min cell by about 1 point. The pistol class mixes glock18 (T) and usp (CT) with different clip sizes (20 vs 12), so use the per-weapon columns for the sim.

## Clips emptied per active-weapon alive minute (added; replaces the pooled emptied-clips bar)
Same script and rules. Emptied = the clip goes 1 -> 0 on the same weapon between consecutive rows. Rate = emptied / active-weapon alive minutes (divide by 60 for per alive-second). Per run: rate [n emptied, active min]; `na` under 1 active min.

| run | m4a1 | pistol (all) | glock18 (T) | usp (CT) |
|---|---|---|---|---|
| r1 | 0.45 [2, 4.4] | 1.66 [8, 4.8] | 1.87 [3, 1.6] | 0.77 [2, 2.6] |
| r2 | 0.22 [1, 4.6] | 2.19 [10, 4.6] | 1.22 [2, 1.6] | 2.73 [8, 2.9] |
| r3 | 0.42 [3, 7.1] | 1.05 [6, 5.7] | 0.45 [1, 2.2] | 1.51 [5, 3.3] |
| r4 | 0.00 [0, 1.9] | 1.61 [10, 6.2] | 0.54 [2, 3.7] | 3.27 [8, 2.4] |
| r5 | 1.05 [3, 2.8] | 2.55 [14, 5.5] | 0.62 [1, 1.6] | 3.38 [13, 3.8] |
| r6 | 0.69 [3, 4.4] | 1.51 [11, 7.3] | 0.92 [3, 3.3] | 1.61 [6, 3.7] |
| r7 | na [1, 0.8] | 1.43 [9, 6.3] | 1.11 [3, 2.7] | 1.68 [6, 3.6] |
| r8 | 1.09 [3, 2.8] | 1.27 [9, 7.1] | 1.28 [2, 1.6] | 1.09 [5, 4.6] |
| pooled (descr.) | 0.56 [16, 28.8] | 1.62 [77, 47.5] | 0.93 [17, 18.3] | 1.96 [53, 27.0] |
| per-run range, sd | 0.00-1.09, 0.38 (7 runs) | 1.05-2.55, 0.46 | 0.45-1.87, 0.44 | 0.77-3.38, 0.93 |

Counts are small (m4a1 0-3 emptied per run), so per-run spread is wide: one clip moves a 3-5 min cell by 0.2-0.4. Other classes and weapons are in `reload_share.out.txt` (rifle 0.49 [24, 49.2], smg 1.20 [69, 57.5]).

## Partial-reload fraction (added)
Partial reload = a completed reload that started with clip > 0 (read from the row before the clip rise); fraction = partial / all completed reloads. Per run [n partial / n reloads]:

| run | m4a1 | glock18 (T) | usp (CT) | rifle | pistol (all) |
|---|---|---|---|---|---|
| r1 | 80% [4/5] | 0% [0/3] | 40% [2/5] | 78% [7/9] | 18% [2/11] |
| r2 | 83% [5/6] | 50% [1/2] | 0% [0/7] | 67% [6/9] | 11% [1/9] |
| r3 | 75% [6/8] | 75% [3/4] | 43% [3/7] | 82% [9/11] | 55% [6/11] |
| r4 | 100% [2/2] | 67% [4/6] | 14% [1/7] | 86% [6/7] | 38% [5/13] |
| r5 | 60% [3/5] | na [0/0] | 31% [4/13] | 75% [6/8] | 31% [4/13] |
| r6 | 25% [1/4] | 25% [1/4] | 40% [4/10] | 25% [1/4] | 38% [6/16] |
| r7 | 100% [1/1] | 67% [4/6] | 29% [2/7] | 75% [3/4] | 46% [6/13] |
| r8 | 33% [1/3] | 0% [0/2] | 50% [4/8] | 71% [5/7] | 38% [5/13] |
| pooled (descr.) | 68% [23/34] | 48% [13/27] | 31% [20/64] | 73% [43/59] | 35% [35/99] |

smg: pooled 52% [51/99]. The m4a1 pooled value from the direct count (68%, 23/34) differs from (reloads - clips emptied)/reloads = 18/34 = 53%: 16 m4a1 clips were seen emptied but only 11 reloads started from clip 0, so 5 emptied clips never completed a reload on the same weapon (death or weapon switch first). Use the direct count. Cells are small (1-13 reloads); per-run spread is wide.
