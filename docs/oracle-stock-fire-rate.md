# Stock fire rate S (r1-r8, ReGameDLL on retail HLDS, oracle map aim_duztec)

Script: `packages/sim/test/fixtures/oracle/stock-rerun/fire-rate/fire_rate.py.txt` (run: `python3 fire_rate.py /tmp/stall-rerun2-r{1..8}.log`; copy without `.txt`). Output: `fire_rate.out.txt`, `fire_rate.json`. Logs are the r1-r8 stall-rerun2 logs (DUZS/DUZE rows). MEASURED, n = 8 runs, 189.4 alive bot-min, 58.1 visible min.

## Definitions (same for the sim run)
- DUZS row = one player per ~10 ms frame; rows de-duplicated by (id, t). Alive time counts only after the bot first moves in that life (freeze time excluded).
- A shot = the clip falls by EXACTLY 1 between consecutive rows (dt <= 50 ms), same active weapon, both rows alive. Reload rows (clip rises), weapon-change rows, death rows and multi-drops are never counted. Multi-drop rounds in r1-r8: 0.
- Visible = DUZS field 11 = `CCSBot::IsEnemyVisible()` (game_shared/bot/bot.cpp, DUZ_STALL block), 1 on the row. The sim script must use the sim's equivalent of the same predicate. Shots on non-visible rows: 44 of 9477 (0.46%). They are counted in S per alive bot-min and NOT in S per visible min (numerator = shots on visible rows, denominator = visible time).
- Reuse on the sim: only `read_rows()` is stock-log specific (it yields one tuple per player per frame: t, id, x, y, dead, vis, active weapon id, clip, plus an optional DUZE-style fired flag). All counting, closure and tables are unchanged. Class map, clip sizes and reload times are tables at the top of the script.
- No cumulative shots counter exists in DUZS. DUZE has a per-frame `fired` flag (field 27, only logged while an enemy is visible or the bot is attacking); used as an independent count.
- Clips emptied = clip 1 -> 0 on the same weapon. Clip sizes = max C observed (see `fire_rate.out.txt`).

## Result (per run first; pooled descriptive)
| run | alive min | vis min | shots | S per visible min | S per alive bot-min | emptied per alive bot-min | DUZE fired | closure |
|---|---|---|---|---|---|---|---|---|
| r1 | 26.1 | 8.1 | 1444 | 171.9 | 55.3 | 1.00 | 1267 | 0.96 |
| r2 | 22.9 | 7.7 | 1130 | 146.6 | 49.3 | 0.92 | 1220 | 0.93 |
| r3 | 25.9 | 7.2 | 1084 | 150.8 | 41.8 | 0.58 | 1225 | 0.91 |
| r4 | 23.3 | 6.8 | 1089 | 160.2 | 46.8 | 0.94 | 1149 | 0.93 |
| r5 | 21.4 | 7.2 | 1229 | 170.6 | 57.4 | 1.35 | 1234 | 1.04 |
| r6 | 22.1 | 5.9 | 1022 | 173.5 | 46.3 | 0.91 | 962 | 0.93 |
| r7 | 24.1 | 7.4 | 1432 | 193.8 | 59.5 | 1.16 | 1201 | 0.96 |
| r8 | 23.6 | 7.7 | 1047 | 135.2 | 44.4 | 0.85 | 1123 | 1.01 |
| per-run mean (sd) | | | | 162.8 (17.3), range 135-194 | 50.1 (6.1), range 42-59 | 0.96 (0.21) | | |
| pooled | 189.4 | 58.1 | 9477 | 162.5 | 50.0 | 0.96 | 9381 | |

`closure` = (clips emptied + partial clips, from per-segment clip bookkeeping) / (rounds / clip size), non-shotgun. All 8 runs within 9% (bar: 15%). DUZE fired vs clip-drop shots per run: -12%, +8%, +13%, +6%, +0.4%, -6%, -16%, +7%; pooled -1%.

By class, pooled, descriptive (S per visible min / per alive bot-min): rifle 159.8 / 47.4 (n 2332 shots); smg 241.1 / 83.9 (4827); pistol 108.0 / 42.8 (2031); shotgun 60.7 / 15.9 (190); sniper 29.9 / 7.3 (31). Per run and class, S per visible min (n shots on visible rows):

| run | rifle | smg | pistol |
|---|---|---|---|
| r1 | 175.8 (279) | 260.7 (874) | 103.3 (208) |
| r2 | 154.7 (350) | 198.1 (512) | 96.7 (249) |
| r3 | 148.6 (406) | 251.9 (400) | 92.0 (194) |
| r4 | 156.4 (280) | 251.8 (444) | 128.6 (309) |
| r5 | 176.7 (311) | 251.5 (610) | 111.4 (280) |
| r6 | 172.3 (198) | 253.8 (521) | 126.1 (284) |
| r7 | 172.0 (211) | 251.2 (952) | 118.0 (265) |
| r8 | 141.6 (284) | 206.7 (484) | 89.8 (242) |

Shotgun and sniper (n 4-44 and 1-13 shots per run) are in `fire_rate.out.txt`, with S per alive bot-min and visible minutes per cell.

## Why S per visible min looks high against the reload share
Bots are visible-to-an-enemy only 30.7% of alive time and fire almost only then. 160 rounds per visible min is 47 per alive bot-min. Reload cross-check: reloads seen (clip rises) x ReGameDLL reload times [S] give 4.8-8.7% of alive time per run (stock DUZE reloading share 3.2-8.1%, mean 5.7%), so the clip counts and the reload share agree. Most clips are not emptied: bots reload partial clips when the enemy is gone (rifle: 24 emptied vs 59 reloads). The 5.3 clips per visible min check divides by visible time, but reload time is spent mostly off-visible, so it is not a consistency test on the visible-min basis. Judge to decide; both denominators are given. The sim should run the same script on its own log and compare S per alive bot-min and per visible min.

Caveats: the dt<=50 ms row filter drops shots seen across a gap (segment bookkeeping 943-1444 vs 1084 in r3 shows the worst case, -13%); clip sizes are observed maxima; reload durations are [S].
