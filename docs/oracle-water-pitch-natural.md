# Natural-bot look pitch while wet (rig, aim_duztec)

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

Label: MEASURED-UNDER-ARTIFACT (was VERIFIED; measurement, committed fixtures). Rig: ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839 + rig-only hooks, cs.so md5 7f1976f764b997bf05e845841f9d1687 (DUZ_WATER hook now logs every bot with `ly` = m_lookYaw, `lp` = m_lookPitch, `ax` = pev->angles.x; hook text in `duz-water-hook.txt`), map aim_duztec (bsp md5 d7acceed15d31d80285eb400c5ebc435). Four natural runs r5-r8: stock ReGameDLL bots, 6 T + 6 CT, Default skill, `run-stall.sh` with DUZ_WATER=1, 120 game-seconds each (watchdog kill past t 125); r5 ran long (t to 1040) because the first watchdog misparsed the t field. Fixtures: `r5-r8.duzw.txt` (DUZW lines only); analyzer `pitch_analyze.py.txt`.

Note: bots never write v_angle.x (it stays 0.00), so look pitch is m_lookPitch (`lp`), normalized > 180 -> -360; negative = looking up. Wet entries are an early-round behavior: once rounds become quick fights (r5 after t 60) wet frames stop.

Definitions (judge bars set before data): wet = waterlevel > 0; at-wall = |x - (-1664)| <= 40 (bank wall face x -1664, hull stops at -1680.03); a wet-at-wall episode = one bot's contiguous run of wet-at-wall frames; wl2 share = share of wet-at-wall frames where the bot reaches waterlevel 2 within the next 100 of its frames (1 s).

## Results
| run | wet frames | wet-at-wall frames | episodes | pitch wet med | pitch wet-at-wall med | wl2-within-1s share |
|---|---|---|---|---|---|---|
| r5 | 1355 | 0 | 0 | -14.1 | - | - |
| r6 | 22265 | 1107 | 6 | -1.4 | -0.0 | 108/1107 = 9.8% |
| r7 | 30763 | 4771 | 14 | -0.9 | -1.6 | 19/4771 = 0.4% |
| r8 | 37403 | 6105 | 12 | -5.3 | +10.6 | 406/6105 = 6.7% |
| total | 91786 | 11983 | 32 | | | 533/11983 = 4.4% |

Episode count 32 meets the floor of 30; 4 runs meet the run floor. r5 had zero at-wall frames: its 3 wet bots fell at the deep west end (x about -1904) and never reached the bank.

Look pitch while wet: median near 0 (level), q25 about -18 (looking up), q75 about +9 (looking down); 52-60% of wet frames look up. At the wall specifically the pitch is near level (medians -1.6 to +10.6 by run); submerged mid-channel bots look up more (r5 med -14.1, west-end). Per-bot table (at-wall n/med, away n/med) is in the analyzer output; medians by bot range -22 to +17 at the wall, -49 to +59 away.

## Per-episode numbers (judge-required; window rule as in the headline share)

A frame counts as a success if any of its own next 100 frames (itself included) is waterlevel 2 - so YES, a frame already at wl2 counts; the 4.4% share is mostly "already deep". Episodes are one bot's contiguous wet-at-wall frames; frames within an episode are not independent (r7: 4771 frames in 14 episodes).

| run | episodes | first-contact success (episode has any wl2-within-1s frame) | strict first-contact (wl<2 -> wl2 entry within 1s) | per-frame strict share |
|---|---|---|---|---|
| r6 | 6 | 2/6 = 33.3% | 0/6 | 0.0% (0/1107) |
| r7 | 14 | 2/14 = 14.3% | 2/14 = 14.3% | 0.3% (14/4771) |
| r8 | 12 | 3/12 = 25.0% | 1/12 = 8.3% | 0.3% (20/6105) |
| total | 32 | 7/32 = 21.9% | 3/32 = 9.4% | 0.3% (34/11983) |

Per-episode success-frame fraction: median 0.00, max 1.00 (most episodes never reach wl2 at the wall; the successful ones are deep most of their frames).

Sim comparison (bar set by the judge before any sim tuning): the sim's per-frame share within 15 pp of the oracle 4.4% AND per-episode first-contact success within 20 pp of the oracle 21.9%; a sim number outside the oracle per-run spread 0.4-9.8% is a fail. The sim's numbers come from implementer 11.

Limits: one map, one bank (east wall); wet behavior is concentrated in the first ~60 game-seconds of a match; m_lookPitch is the bot's desired pitch (the rendered view lags it through the aim spring, not logged here); episodes pooled across both teams.
