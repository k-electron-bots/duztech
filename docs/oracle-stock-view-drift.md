# Stock view-angle motion when no enemy is visible (r1-r8 baseline, no bar)

Label: VERIFIED-measured on rig build f14d86f6, runs r1-r8 (`oracle-stock-r1-r8.md`). Baseline only. Rerunnable: `stock-rerun/view_drift.py.txt` reads `r{1..8}.duzcmd.txt.gz` (new, the DUZCMD lines) and `r{N}.cmdjoin.csv.gz`; printed output `view-drift-output-r1-r8.txt` has every per-run line.

## Definition
- Unit: consecutive bot command pairs (DUZCMD, about 41 ms apart; pairs 20-80 ms apart only), same bot, both commands alive, t30..150, `enemy_visible` 0 or -1 and `engaged` not 1 (cmdjoin flags). So no visible enemy and not attacking; this includes Hunt, Idle, InvestigateNoise, MoveTo and Hide states.
- dyaw (wrapped to +-180) and dpitch between the two commands' `va`; angular speed = hypot(dyaw, dpitch) / dt in deg/s; lag-1 autocorrelation of dyaw and of dpitch per (run, bot) series (clusters, n=96, bots with >=30 pairs), then the mean and sd over clusters.
- Split by horizontal speed from DUZCMD org over the same pair: stationary under 10 u/s, moving at 10 u/s or more.

## Per run, stationary subset (under 10 u/s)
| run | n pairs | median abs dyaw deg/cmd | p90 | median abs dpitch | share of pairs over 100 deg/s |
|---|---|---|---|---|---|
| r1 | 4287 | 0.04 | 6.66 | 0.01 | 0.141 |
| r2 | 4395 | 0.05 | 6.96 | 0.02 | 0.166 |
| r3 | 4998 | 0.05 | 6.67 | 0.01 | 0.160 |
| r4 | 5440 | 0.04 | 6.86 | 0.01 | 0.172 |
| r5 | 4264 | 0.05 | 7.63 | 0.01 | 0.180 |
| r6 | 3373 | 0.04 | 6.67 | 0.02 | 0.142 |
| r7 | 4475 | 0.04 | 6.67 | 0.02 | 0.156 |
| r8 | 3248 | 0.04 | 7.69 | 0.02 | 0.169 |

## Pooled r1-r8 (descriptive only)
| subset | n pairs | median abs dyaw | p90 | p99 | sd dyaw | median abs dpitch | p90 | p99 | speed median / p90 / p99 deg/s | share over 100 deg/s | ac1 yaw (mean, sd over 96 bot-runs) | ac1 pitch |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| no enemy, all | 98,449 | 0.49 | 8.93 | 20.00 | 5.44 | 0.02 | 0.54 | 6.67 | 13.1 / 228 / 487 | 0.196 | 0.89 (0.14) | 0.80 (0.07) |
| stationary | 34,480 | 0.04 | 6.67 | 20.00 | 4.58 | 0.01 | 0.48 | 6.69 | 1.2 / 196 / 483 | 0.161 | 0.88 (0.07) | 0.72 (0.09) |
| moving | 63,969 | 0.84 | 9.69 | 20.00 | 5.85 | 0.02 | 0.56 | 6.49 | 21.1 / 239 / 489 | 0.214 | 0.86 (0.17) | 0.76 (0.09) |

## Reading
- The distribution is bimodal: a stationary bot's view barely changes between commands (median 0.04 deg yaw, 0.01 deg pitch), and then turns in bursts (p90 6.7 deg per command, about 160 deg/s). 16% of stationary pairs and 21% of moving pairs exceed 100 deg/s.
- p99 of abs dyaw is 20.0 deg per command in every pooled subset and in each per-run line, and p99 of the speed is about 480-490 deg/s. A ceiling at about 20 deg per command looks present in the data; I did not trace its source.
- Autocorrelation is high (yaw 0.86-0.89, pitch 0.72-0.80): consecutive command deltas move together, so the per-command increments are not white noise. A smooth 2.0-deg drift term (`cs_bot_update.cpp:165-175`, amp 2.0, 0.5 scoped sniper) cannot be separated from look-around and path turning in this data, because the log has no separate drift channel. No drift amplitude is claimed. No sniper-scoped subset was extracted (carriers are 3-4 bots, `oracle-stock-r1-r8.md`).
- IsViewMoving relevance (100 deg/s): the 100 deg/s share above is the stock reference for it.
