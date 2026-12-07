# Oracle kills per 60 s, falls and drowning (12 bots, aim_duztec)

Rig: ReGameDLL source build, 6T+6CT stock bots (Duz1-12, Default profile skill 50), 6 runs of 540 s after join (rl-1..6), real time. Raw logs (round/kill/suicide lines, DUZJ samples, DUZDMG lines) in `fixtures/oracle/kills-falls-drowning/run-N.txt`; analyzers `killtab.py.txt`, `rounds.py.txt`, `falls.py.txt`, `drown.py.txt`; outputs `killtab.txt/json`, `falls.json`, `drown.json`, `rounds.json`. Difficulty: the rig profile db has only Duz profiles (all Default); no stock difficulty tiers exist here, so no difficulty split was run.

Round time is wall-clock 1 s resolution from the server log (Round_Start to Round_End); kills and world deaths are timed the same way relative to Round_Start. The first round of each run (join phase) is excluded. The last round of rl-6 ended at server shutdown (32 s) and is included. Alive bot-seconds come from DUZJ samples (2 s) per round.

## Player kills (killed lines), 22 rounds, 2499 s of round time
- Pooled: 75 kills, 1.80 per 60 s, 0.00405 per alive bot-second.
- Per run (kills per 60 s / per bot-second): rl-1 1.84 / .00369, rl-2 1.80 / .00378, rl-3 1.94 / .00448, rl-4 2.07 / .00491, rl-5 1.94 / .00457, rl-6 1.23 / .00287. Range 1.23 to 2.07.
- Per 60 s segment of round time, pooled (kills over round-seconds that reached the segment): 0-60 s 51 over 1286 s = 2.38 per 60 s; 60-120 s 14 over 842 s = 1.00; 120-180 s 7 over 287 s = 1.46; 180-240 s 2 over 79 s = 1.52. Per-run segment tables are in killtab.txt.
- First kill time over 21 rounds with a kill (1 round had none): median 13 s, min 7, max 56; sorted 7, 7, 8, 9, 9, 10, 10, 11, 12, 12, 13, 13, 14, 14, 15, 26, 32, 34, 39, 55, 56.

## World deaths are drowning
- 119 world deaths in the same rounds, 2.86 per 60 s (pooled), against 75 player kills. The log line is "committed suicide with worldspawn (world)".
- DMG_DROWN (type 16384, about 5 hp per tick, attacker 0): 255 episodes (consecutive events per victim, gap <= 2.5 s), 3507 ticks. 179 episodes ended in death within 2 s of the last tick, 76 did not. Episode length median 14.1 s, max 20.1 s. Episodes start at z -224 to -64, the water channel (surface z -64, fidelity row 1.106). Entry height is not logged.

## Falls (DMG_FALL, type 32), 6 runs
- 123 events, 1451 hp in total, none fatal (hp before minus damage > 0 in every event).
- Impact z (32 u buckets): -32 (the pit floor, origin z about -28): 112 events; 0: 1; 64: 4; 96: 2; 128: 4.
- Drop = peak z in the previous 2.5 s minus impact z: 150-199 u 77 events, 200-249 u 20, 250-299 u 9, 300-349 u 15, 350+ 2. The per-event rows (time, victim, x, y, z, peak z, drop, damage, hp before and after) are in falls.json.
- Most frequent impact cells (100 u grid): (-1400,-700) 20, (-1200,-100) 16, (-1400,-600) 11, (-2400,-100) 10, (-1400,-800) 8. Naming of the drop (plateau edge, stairs, etc.) is not done; positions are given only.
- Rate: 123 events over 18540 alive bot-seconds in the kills table rounds is not used; over all samples, see falls.json (event times and ids).

## Caveats
Small samples (22 rounds). Wall-clock second resolution for round timing. Type 16777216 (6 events of the first 3 runs, 44 hp) was not identified. Peak-z drop is an estimate from per-frame positions, not a logged fall start.
