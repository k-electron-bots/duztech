# Stock natural runs r1-r8: pooled spreads (same build, same scenario)

Label: VERIFIED-measured on rig build f14d86f6 (cs.so md5 f14d86f69e5c18639afce1e541eb74cc), r5-r8 captured Dec 7 10:00-10:17 with the same run-stall.sh env as r1-r4 (DUZ_STALL=1, DUZ_IN=/nonexistent, DUZ_CMD/E/FT/STATE/WATER/WET/WSTART=1, aim_duztec, 6 T v 6 CT, t30..150 analysis window, 250 s per run). No new instrumentation. Definitions are those of `oracle-stock-exchange-ttk.md` and `oracle-stock-round-baselines.md`. Every number below is rerunnable from committed files in `stock-rerun/` (`r{1..8}.*.gz`):
- `exchange_ttk.py.txt` -> `exchange-ttk-output-r1-r8.txt` (RUNS=1,2,3,4 still reproduces the old output, diff empty)
- `round_baselines.py.txt` -> `round-baselines-output-r1-r8.txt`
- `f10_taxonomy.py.txt` r{1..8}.duze-duzon.txt.gz -> `f10-taxonomy-r1-r8.json`
- `stock_extra.py.txt` -> `stock-extra-output-r1-r8.txt` (fire fraction, DUZST with and without Buy, stationary share, sniper carriers)
Raw logs `/tmp/stall-rerun2-r1..r8.log` are not committed; the per-run extracts are. Per-run values first, pooled values are descriptive only, no bars.

## Exchange (n = 12 bots per run, 8 runs, 96 bot-runs)
| run | shots | hit rate | 400-799 u hit rate | kills | kills per alive bot-min | shots per kill (mean) |
|---|---|---|---|---|---|---|
| r1 | 625 | 27.8% | 32.3% | 25 | 1.85 | 6.96 |
| r2 | 764 | 26.4% | 26.2% | 27 | 1.97 | 7.89 |
| r3 | 560 | 25.9% | 29.0% | 25 | 1.69 | 6.04 |
| r4 | 822 | 27.6% | 28.7% | 32 | 2.17 | 8.13 |
| r5 | 791 | 24.5% | 22.1% | 28 | 2.27 | 8.30 |
| r6 | 631 | 19.2% | 16.7% | 13 | 1.04 | 7.23 |
| r7 | 724 | 26.1% | 25.5% | 24 | 1.76 | 8.17 |
| r8 | 669 | 20.5% | 23.3% | 19 | 1.50 | 7.00 |

(run, bot) clusters n=96: kills per alive-min mean 1.78, sd 1.33; hit rate mean 25.7%, sd 11.2 (min 0, max 58); shots per bot-run mean 58, sd 25.
The r1-r4 usable range for the 400-799 band (26-32%) is wider with r5-r8: 16.7-32.3%. Shots per kill per run is 6.0-8.3 (r1-r4 said 6.0-8.1). Kills per alive bot-min per run is 1.04-2.27 (r1-r4 said 1.69-2.17); r6 is the low run (13 kills). Per-run TTK means 2.1-4.1 s with heavy tails (r3 max 63.5 s, r5 max 43.2 s), see the output file.

## F10 and fire-cause shares (percent of visible-enemy seconds, DUZE/DUZON, taxonomy as in `oracle-stock-rerun.md`)
Pooled visible seconds 2009; F3 38.6, F13 34.6, F10off 9.3, F7 6.4, F6 3.0, N1 2.6, N2 2.4, N3 1.9. Per run:
| run | visible s | F3 | F13 | F10off | F7 | F6 |
|---|---|---|---|---|---|---|
| r1 | 223 | 37.6 | 35.0 | 11.7 | 4.3 | - |
| r2 | 289 | 42.3 | 32.6 | 8.2 | 6.4 | 5.0 |
| r3 | 183 | 39.8 | 38.0 | 11.7 | 2.7 | - |
| r4 | 287 | 40.7 | 35.8 | 8.3 | 4.1 | 3.0 |
| r5 | 264 | 33.2 | 37.3 | 8.0 | 5.8 | 6.5 |
| r6 | 229 | 39.9 | 34.4 | 7.6 | 7.7 | - |
| r7 | 266 | 38.9 | 33.9 | 9.2 | 11.3 | - |
| r8 | 269 | 36.5 | 30.9 | 10.8 | 7.6 | 6.4 |
Spread across runs: F3 33.2-42.3, F13 30.9-38.0, F10off 7.6-11.7. Per bot-run F10off mean 10.1%, se 0.5. F10off split by cause (pooled, 12,634 frames): B 25.4%, C 67.2%, D 6.4%, U 0.7%, noON 0.3%.

## Fire fraction
Definition (mine, stated because the ledger basis is not committed): DUZCMD commands of an alive bot at t30..150 with IsAttacking true (`engaged` in the cmdjoin CSV), weapon class not knife or none, fraction with IN_ATTACK (buttons & 1). Per run: r1 0.298, r2 0.328, r3 0.330, r4 0.316, r5 0.348, r6 0.316, r7 0.293, r8 0.272. Pooled 45,089 commands: 0.312. (run, bot) clusters n=96 (>=20 commands): mean 0.318, sd 0.083, min 0.166, max 0.555. Judge note: r1 0.2978 here matches the older 0.2984 basis, so ledger rows 1.261 and 1.266 stay valid for r1-r4. The 0.2848 figure is a different (new-pass) basis and does not match this definition.

## DUZST shares (percent of bot-seconds, buckets as in `oracle-stock-round-baselines.md`)
| basis | run | n | engaged | hunt | hide | other |
|---|---|---|---|---|---|---|
| with Buy | r1-r8 | 942-1215 | 22.6-36.2 | 18.4-42.1 | 10.4-20.4 | 19.3-35.8 |
| without Buy | r1-r8 | 835-1077 | 25.4-40.1 | 20.6-47.5 | 11.7-22.2 | 12.0-28.8 |
Per run with Buy (engaged/hunt/hide/other): r1 28.7/33.2/16.1/22.0, r2 31.7/18.4/14.1/35.8, r3 22.6/42.1/10.4/24.9, r4 35.3/20.9/14.2/29.6, r5 36.2/20.3/16.5/27.1, r6 31.0/31.9/14.7/22.5, r7 33.4/32.8/14.5/19.3, r8 30.2/23.0/20.4/26.4. Without Buy: r1 31.2/36.0/17.5/15.3, r2 34.8/20.6/15.7/28.8, r3 25.4/47.5/11.7/15.3, r4 40.1/23.9/16.2/19.8, r5 40.0/22.9/18.6/18.6, r6 33.4/34.4/15.8/16.5, r7 35.3/36.5/16.2/12.0, r8 33.0/25.2/22.2/19.6.
(run, bot) clusters n=96, mean (sd): engaged 32.0 (11.3) with Buy, 36.1 (13.7) without; hide 15.3 (11.2) with, 17.5 (12.9) without. Hide spans 0 to 55% per bot-run.
Ledger 1.266 engaged 31.6%: sample-pooled r1-r8 with Buy is 32.0% as a bot-run mean; the r1-r4 bases do not give 31.6 (29.5 with Buy, 32.8 without). The source of 31.6 is not in committed data; per the judge, 31.6% engaged is retired as unreproducible. Use the per-run and cluster values here.

## Round length (full rounds, a round ending at t >= 249 s is excluded as capture-truncated)
| run | n | length mean s | sd | first kill mean s | wins |
|---|---|---|---|---|---|
| r1 | 4 | 39.4 | 14.3 | 8.1 | T4 |
| r2 | 4 | 46.4 | 18.5 | 7.8 | T4 |
| r3 | 5 | 37.8 | 17.3 | 8.7 | T4 CT1 |
| r4 | 4 | 42.4 | 18.1 | 9.1 | T3 CT1 |
| r5 | 5 | 41.3 | 10.3 | 9.0 | T4 CT1 |
| r6 | 3 | 62.6 | 12.0 | 9.7 | T2 CT1 |
| r7 | 5 | 40.2 | 13.5 | 9.3 | T3 CT2 |
| r8 | 4 | 52.9 | 11.2 | 9.0 | CT4 |
Pooled n=34: length mean 44.4, sd 16.4, median 41.4; first kill mean 8.8, sd 1.8, median 8.7. T won 24, CT 10, draws 0. Mean alive at end: T 2.18, CT 0.71. T wins per run range from 0 of 4 (r8) to 4 of 4, so the T-win asymmetry seen in r1-r4 (15 of 17) is weaker with n=34 (24 of 34, 71%). Informational row only.

## Stationary share (judge ask, stock-comparable, no bar)
Definition: horizontal speed of an alive bot from DUZS positions over the forward 0.5 s window [t, t+0.5] (both ends alive), t30..149.5, counted per alive sample, then per run and per (run, bot) cluster. Threshold named: under 10 u/s (5 and 20 also in the output). Per run share under 10 u/s: r1 0.335, r2 0.402, r3 0.342, r4 0.418, r5 0.416, r6 0.366, r7 0.401, r8 0.321; mean 0.375, sd 0.036 across runs. Under 5 u/s: 0.297-0.404 (mean 0.354). Under 20 u/s: 0.364-0.453 (mean 0.416). Per-bot spread within a run is large (under 10 u/s, r1 bots 0.19-0.56). This includes bots standing still while engaged or holding in Hide, it is not a "no path progress" metric. Sample cadence is the DUZS frame log.

## Sniper carriers (DUZS weapon column: scout 3, sg550 13, awp 18, g3sg1 24; alive, t30..150)
Stock bots do carry them in 5 of 8 runs: r1 awp (bot 2, 345 frames) and scout (bot 7, 3,099 frames); r3 awp (bot 8, 2,583); r5 awp (bot 12, 425) and scout (bot 5, 186); r6 awp (bot 4, 3,530). None in r2, r4, r7, r8. No sg550 or g3sg1. DUZST samples as a carrier: r1 69 (engaged 30, other 24, hunt 15, hide 0); r3 58 (hunt 40, engaged 14, hide 4); r5 10 (hide 3, other 5, hunt 1, engaged 1); r6 62 (engaged 20, hide 17, other 16, hunt 9). Pooled 199 samples: hide 24 (12%), engaged 65 (33%), hunt 65 (33%), other 45 (23%). Carrier samples are 3 bots over 8 runs, a small sample; hide share is within the all-bot range (10-20%). Camp/hold is not separable from Hide in the log. Bots below 310 u switch to a pistol (cs_bot_attack.cpp:314-321), so the weapon column at a given sample may read pistol for a carrier.

## Not done here
View drift baseline (DUZCMD view angles) and falls are next. No gap captures beyond r5-r8.
