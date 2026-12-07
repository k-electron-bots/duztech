# Stock shots fired at an already-dead target (r1-r8)

Script `packages/sim/test/fixtures/oracle/stock-rerun/corpse-shots/corpse_shots.py.txt` (imports `CLASS` from `../fire-rate/fire_rate.py`; copy both without `.txt`). Output `corpse_shots.out.txt`, `corpse_shots.json`. MEASURED, n = 8 runs, 337 deaths.

## Definition
DUZS can give this: field 12 `eid` is the shooter's current enemy (CCSBot::GetEnemy) and every player has a dead flag per row. A corpse shot = a shot (clip falls by exactly 1, same weapon, alive shooter, dt<=50 ms, as in the fire-rate doc) whose shooter's `eid` is a player whose latest row has dead != 0. Death = a player's dead flag going 0 -> nonzero (any cause; the killer is not in DUZS, so the unit is per death, not per kill; a death caused by a non-bot or by the world counts too). Shots are counted from every bot targeting the victim. Row order inside one frame can lag the victim's death by one frame, so a second figure excludes shots within 20 ms of the death row.

## Result (per run, then pooled descriptive)
| run | deaths | deaths with >=1 corpse shot | corpse shots | per death | per death excl. <20 ms | max in one death | median / max delay after death (s) |
|---|---|---|---|---|---|---|---|
| r1 | 42 | 41 | 170 | 4.05 | 3.43 | 11 | 0.25 / 0.63 |
| r2 | 42 | 38 | 146 | 3.48 | 2.93 | 11 | 0.31 / 0.70 |
| r3 | 42 | 37 | 157 | 3.74 | 3.17 | 10 | 0.25 / 0.67 |
| r4 | 43 | 39 | 153 | 3.56 | 3.12 | 12 | 0.37 / 0.79 |
| r5 | 49 | 42 | 203 | 4.14 | 3.71 | 12 | 0.33 / 0.71 |
| r6 | 36 | 29 | 107 | 2.97 | 2.61 | 9 | 0.29 / 0.95 |
| r7 | 44 | 39 | 169 | 3.84 | 3.36 | 12 | 0.29 / 0.73 |
| r8 | 39 | 35 | 112 | 2.87 | 2.41 | 8 | 0.25 / 0.63 |
| pooled | 337 | 300 (89%) | 1217 | 3.61 | | 12 | 0.29 / 0.95 |

Per affected death (n = 300): median 3 shots, mean 4.06, max 12. Delay of corpse shots after the death row, pooled (n = 1217): 0-0.02 s 165; 0.02-0.1 s 95; 0.1-0.25 s 190; 0.25-0.5 s 511; 0.5-1.0 s 256; none later than 0.95 s. p90 0.58 s.

Caveats: `eid` is what the bot targets, so a corpse shot is a shot at a stale target, not proof the bullet hit the body. Several bots can target one dead player, so the per-death count mixes shooters; the sim must use the same grouping (all bots whose eid is the dead player, per death row). The sim's window should be compared per run (sd of per-death rate 0.5 across runs).
