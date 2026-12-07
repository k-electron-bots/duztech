# Round length, time to first kill, end survivors, DUZST shares (stock runs r1-r4)

Label: VERIFIED-measured on rig build f14d86f6 (see `oracle-stock-rerun.md`). Source: committed extracts `stock-rerun/r{1..4}.duzs.txt.gz`, `r{N}.roundlog.txt.gz` (L-lines of the server log with the last DUZS time), `r{N}.duzst-ws.txt.gz`. Analyzer `stock-rerun/round_baselines.py.txt`, printed output `round-baselines-output.txt` (rerun from committed files reproduces it). Natural runs, 6 T v 6 CT bots, map aim_duztec, run-stall.sh (DUZ_STALL=1).

## Definitions
- Round: Round_Start event to the first Terrorists_Win / CTs_Win / Round_Draw event. Times are DUZS sim time of the last sample before the log line.
- Time to first kill: Round_Start to the first "killed" log line of that round.
- End survivors: deadflag 0 in the first DUZS sample more than 0.05 s after the end event.
- Rounds ending at t >= 249 s are cut by capture end and excluded (r2 round 5 draw, r3 round 6). They are listed in the output as TRUNC.
- The first round of each run starts at about t22 (the capture's initial restart) and is included.

## Per run (full rounds only)
| run | n rounds | length mean s | sd | min-max | first kill mean s | sd | wins |
|---|---|---|---|---|---|---|---|
| r1 | 4 | 39.4 | 14.3 | 25.4-62.7 | 8.1 | 0.5 | T 4 |
| r2 | 4 | 46.4 | 18.5 | 30.2-77.9 | 7.8 | 1.2 | T 4 |
| r3 | 5 | 37.8 | 17.3 | 18.2-66.2 | 8.7 | 1.9 | T 4, CT 1 |
| r4 | 4 | 42.4 | 18.1 | 27.1-73.1 | 9.1 | 1.4 | T 3, CT 1 |
| pooled (descriptive only) | 17 | 41.3 | 17.5 | median 37.5 | 8.4 | 1.5 | T 15, CT 2 |

n is small (17 rounds). Round length spread is large (sd about 17 s); no bar from the pooled mean alone. Per-run means 37.8-46.4 s. First kill is tight: per-run means 7.8-9.1 s.

## End survivors (full rounds)
Mean alive at round end: T 2.76, CT 0.47. T win rounds end with 2-5 T alive. Per-round values are in the output file.
T won 15 of 17 rounds, so the stock bots are strongly T-favored on this map. Do not read it as a sim target without the judge deciding.

## DUZST bucket share of bot-seconds (1 s samples, t30..150, bucket as logged by the rig)
| run | n samples | engaged | hunt | hide | other |
|---|---|---|---|---|---|
| r1 | 1143 | 28.7% | 33.2% | 16.1% | 22.0% |
| r2 | 1134 | 31.7% | 18.4% | 14.1% | 35.8% |
| r3 | 1215 | 22.6% | 42.1% | 10.4% | 24.9% |
| r4 | 1210 | 35.3% | 20.9% | 14.2% | 29.6% |

Per-run spread is large (engaged 22.6-35.3%, hunt 18.4-42.1%). The hunt/other split moves a lot between runs, so only engaged and hide are stable enough to compare, and even those need the per-run range.

## Judge notes (#736)
- n=17 rounds is thin (sd 17.5 s). The baseline is the per-run values above. The pooled mean is descriptive only, not a bar.
- T won 15 of 17: recorded as a stock observation. Cause (verified per judge): spawn geometry, T east comp 1 with 67 areas, CT west comp 0 with 64 areas. The sim winner share is a comparison row, not a bar, until more rounds exist.
- DUZST per-run shares are the stock numbers for the #593 retreat/hide re-gate and the sim Hide recount: hide 10.4-16.1% (pooled about 13.7%), engaged 22.6-35.3%.

## Caveats
- Survivor counts depend on a DUZS sample after the end event; a bot dying in that frame can be off by one.
- Four runs, one map, one seed set. Not a bar.
