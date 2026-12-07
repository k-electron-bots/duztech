# Exchange and TTK from the four stock natural runs (r1-r4)

Label: VERIFIED-measured (analyzer rerun from committed files, diff vs `exchange-ttk-output.txt` empty) on the rig build f14d86f6 (see `oracle-stock-rerun.md`: both builds, 47 hunks classified, hunk 13 inert by logged evidence). Replaces the artifact-era #646 numbers (old rig, g_flBotCommandInterval 0). Source: committed per-run extracts `stock-rerun/r{1..4}.duzs/duze-duzon/duzdmg.txt.gz` (raw logs `/tmp/stall-rerun2-r1..r4.log` not committed; the committed analyzer and its printed output are `stock-rerun/exchange_ttk.py.txt`, `exchange-ttk-output.txt`, `exchange-kills.json`).

## Usable comparison rates (judge ruling on #735)

No bar from the <400 u band (r2 56% is an outlier). Usable rates for a sim comparison:
- kills per alive bot-minute per (run, bot) cluster: mean 1.92, sd 1.34, per-run means 1.69-2.17
- hit rate in the 400-799 u band: 26-32%
- shots per kill per run: 6.0-8.1

A sim comparison must use this exact definition set: kill attribution, TTK visibility, engaged basis, window t30..150, alive-time denominators (all as defined in Basis below and in `exchange_ttk.py.txt`).

## Basis
- Window t 30..150 s, 12 bots per run (6 T, 6 CT), 4 runs = 48 (run, bot) clusters. Cluster unit is (run, bot). Spread below is per run and per (run, bot); there is no bar here from a pooled number alone.
- Engaged non-knife basis: shots are DUZE rows with `fired > 0` (shots issued by FireWeaponAtEnemy), excluding frames where the bot's active weapon (DUZS weapon column at that time) is the knife (29) or a grenade (4, 9, 25). Hits are DUZDMG lines (attacker a bot, victim a bot, bullet damage bit set, attacker not holding knife/grenade).
- Kills: a bot death (DUZS deadflag 0 -> nonzero) with a bot attacker's DUZDMG at most 0.3 s before it. Drowning and other non-bot deaths are not kills. Kill attribution is by the last damager.
- TTK = time from the start of the killer's continuous visibility of that victim (gaps under 0.5 s) to the death. Shots to kill = shots by the killer at that victim in the same span. Kills per alive bot-minute = kills / alive time of the bot in the window (DUZS deadflag 0, frame gaps capped at 0.05 s).
- Bands: <400 u, 400-799 u, 800+ u. Shots are banded by the DUZE `range` at the fire evaluation, hits by DUZDMG `dist` (3D distance at TakeDamage). The two ranges are not the same definition; treat band hit rates as indicative.
- DUZDMG is logged at TakeDamage: `dmg` is post hit-group multiplier and post armor, as TakeDamage sees it, and `hitgroup` is m_LastHitGroup. DUZHIT (pre-multiplier, from TraceAttack) was not on in the natural runs. The hit-group mix below is therefore the TakeDamage mix; the DUZHIT sweep (#730) is a separate capture and the two are not joined.

## Per run (n = 12 bots each)
| run | shots | hits | hit rate | kills | alive bot-min | kills / alive bot-min | TTK s (mean, sd, min-max) | shots to kill (mean, sd, min-max) |
|---|---|---|---|---|---|---|---|---|
| r1 | 625 | 174 | 27.8% | 25 | 13.5 | 1.85 | n=25: 2.10, 1.22, 0.46-4.63 | n=25: 6.96, 5.11, 0-20 |
| r2 | 764 | 202 | 26.4% | 27 | 13.7 | 1.97 | n=27: 2.97, 2.67, 0.12-11.57 | n=27: 7.89, 5.69, 1-23 |
| r3 | 560 | 145 | 25.9% | 25 | 14.8 | 1.69 | n=25: 4.14, 12.16, 0.25-63.53 | n=25: 6.04, 3.90, 0-16 |
| r4 | 822 | 227 | 27.6% | 32 | 14.7 | 2.17 | n=31: 2.52, 1.92, 0.49-7.60 | n=31: 8.13, 6.64, 0-28 |

Per (run, bot) cluster, n = 48: hit rate mean 28.1% (sd 11.4, range 10.0-58.1); shots per bot-run mean 57.7 (sd 25.2, range 20-157); kills per alive bot-minute mean 1.92 (sd 1.34, range 0-4.70).

## Hit rate by range band (per run: shots, hits, rate)
| band | r1 | r2 | r3 | r4 |
|---|---|---|---|---|
| <400 | 116, 26, 22.4% | 64, 36, 56.2% | 94, 24, 25.5% | 148, 41, 27.7% |
| 400-799 | 378, 122, 32.3% | 351, 92, 26.2% | 335, 97, 29.0% | 415, 119, 28.7% |
| 800+ | 131, 26, 19.8% | 349, 74, 21.2% | 131, 24, 18.3% | 259, 67, 25.9% |

The <400 u cell is thin (64-148 shots per run, one run at 56% against 22-28% in the others); do not set a bar on it from these runs alone. The 400-799 band is the best supported.

## Hit-group mix at TakeDamage (counts by run: head 1, chest 2, stomach 3, left arm 4, right arm 5, left leg 6, right leg 7, shield 8)
| run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| r1 | 8 | 25 | 27 | 53 | 15 | 19 | 27 | 0 |
| r2 | 14 | 19 | 45 | 40 | 17 | 25 | 42 | 0 |
| r3 | 15 | 12 | 23 | 26 | 10 | 29 | 30 | 0 |
| r4 | 23 | 27 | 25 | 65 | 21 | 25 | 34 | 7 |

## Caveats
- Hits count TakeDamage events: a bullet that penetrates and hits a second player counts twice, shotgun pellets count individually. Not separated here.
- TTK outlier: r3 max 63.5 s (visibility chained through gaps under 0.5 s across a long duel); sd for r3 is dominated by it. Medians are not computed here.
- Shots to kill 0 appears in rows where the logged visibility/shot pairing did not catch a shot at that victim in the span (kill by a different victim target or by a bullet fired just outside the span); counted as logged.
- Kills are 109 in 4 runs (25, 27, 25, 32); per-run spread in the table is the evidence, not the pooled value.
- Engaged basis excludes knife and grenade periods only by the active weapon at the logged frame.
