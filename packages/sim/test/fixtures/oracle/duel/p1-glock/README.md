# P1 glock18 capture (rig, seeds 0 / 1 / 12345)

Setup (pinned): ent 1 = T, glock18 (wid 17), hp 100, armor 0, at (-2499.99,-987.99,-27.9688) yaw 0. ent 2 = CT, usp, hp 9999, armor 0, idle, at (-1929.99,-987.99,-27.9688) yaw 180, 570 u away, pitch 0 (open-loop aim, hits spread over hit groups). Map aim_duztec, mp_buytime 0, mp_freezetime 0, msec 40 every row, weapon state recorded per row (wid, wstate, clip, shots, acc). Rig md5 9fae18bda269e26fa6a452a47549c26c.

Files: `seedS.in1.csv` (script, ent 1), `target.in2.csv` (ent 2 idle), `seedS.out1.csv` (shooter rows), `seedS.out2.csv` (target rows), `seedS.events.txt`, `gen.py.txt` (script generator), `run.sh.txt` (exact env + driver call). Formats: see ../README.md.

Script segments (rows): 0-24 idle, 25-64 hold fire, 65-94 release, 95-144 ten taps every 5 rows, 145-184 twenty taps every 2 rows, 185-214 release, 215-289 burst toggle (IN_ATTACK2) with fire+release x3, 290-300 toggle back, 301-334 crouch hold and crouch taps, 335-354 idle, 355-390 strafe right/left with taps, 391-410 idle, 411-433 jump then taps in the air, 434-474 idle. Segment boundaries are from gen.py.txt; I did not re-verify each against the CSV.

MEASURED (seed 0, shooter): 40 shots total (clip decrements), first shot at row 25; held attack gives one shot (semi-auto), so tap segments need release rows (they have them). nextprimary right after a shot reads 0.1100 on every shot row (glock semi-auto cycle 0.11 s as the engine stores it). acc at first shot 0.90000 and falls 0.0344 per shot on the 5-row tap cadence (0.86562, 0.83125, 0.79687, 0.76250). Clip goes to 0 at row 177 (first empty) and the engine reloads (clip 20) at row 243; I have not decomposed the reload ticks (that is P4).
Hits (DUZDMG per seed, open-loop aim so hit groups differ with the spread draw): seed 0: 22 hits (hg2 x4, hg4 x12, hg6 x6); seed 1: 14 hits (hg1 x2 dmg 72, hg5 x8, hg6 x3, hg7 x1); seed 12345: 34 hits (hg3 x1, hg4 x27, hg6 x6). dmg is before armor, victim armor 0. Per-seed difference in first-shot spread draw (x,y): seed 0 (-0.4815, -0.5583), seed 1 (-0.7593, 0.0934), seed 12345 (0.2239, -0.5567). The rig seed override is exact (seed column = override on every row).

Not done / not claimed: repeat count (see ../README.md), accuracy-vs-time recovery fit, burst-fire tick analysis, crouch/move/air accuracy tables, sim comparison. Raw rows only; no bounds derived.
