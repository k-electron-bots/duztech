# Sim hit group against the oracle's logged rays (hit-group sweep, 59 hits)

Label: PASS-NARROW. The bar is blind to head, chest and stomach: the 36 kept cells are legs 27, arms 7, head 2, chest 0, stomach 0, and the head<->chest swap mutant is not red on the bar set. Evidence: MEASURED-sim vs the VERIFIED oracle sweep, victim pose partly INFERRED (b1 = 127, stable at 100 and 154). The one kept mismatch (oracle arms, sim head, next to a no-hit neighbor) is a defect-candidate row, n=1, edge-of-silhouette suspected, no action until a follow-up sweep shows a repeat. Follow-up capture (1-2 u steps, head/chest/stomach) is next.

Previous label line: MEASURED comparison, victim pose partly INFERRED (see Pose check). Read-only: no sim edit, no re-pin. Sim: `damage.ts` `traceShot` (calls `liveBoxes` -> `pose.ts` `poseBoxes` and `traceLive` with `TRACE_HITBOX_EPSILON` 0.8, then `LIVE_GROUP`, damage.ts:227; sim main at the time of the run). Oracle: `fixtures/oracle/hitgroup-sweep/` DUZHIT (#730). Files: `hitgroup-sweep/sim-compare/` (`cells.json`, `hgc.test.ts.txt` harness, `summ.py.txt`, `out-*.json` per-cell results, `summary.txt`).

## Cells and bar (ruled by the judge before the run)
- Cell = one DUZHIT hit: range 320 or 800 u, victim yaw 0/45/90, end z relative to the victim origin, logged hitgroup id (1 head, 2 chest, 3 stomach, 4/5 arms, 6/7 legs; sim collapses left/right through LIVE_GROUP).
- Ray: from the attacker origin plus 16.97 (eye) to the logged trace end point (`end=`). Sim call: `traceShot(world with no geometry, eye, unit dir, [victim body], skip attacker)`. No hit, or a hit on another entity, counts as a mismatch, never an exclusion.
- Boundary rule: runs a and b of a (range, yaw) merged and sorted by end z; boundary = midpoint of adjacent samples with different oracle groups; a cell within 3 u of a midpoint is excluded. 23 of 59 excluded, 36 kept. Kept cells by sweep: 320/0 4, 320/45 7, 320/90 7, 800/0 7, 800/45 6, 800/90 5. By oracle group the 36 kept are legs 27, arms 7, head 2, stomach 0, chest 0 (every stomach and chest cell sits next to a boundary).
- A-priori bar: group match of at least 90% on the 36 kept. n=36 is coarse: 4 mismatches is 88.9% (fail), 3 is 91.7% (pass). No re-pin on failure; a failing group is a defect row.

## Result (sim pose b1 = 127, aim frame = logged vframe)
| set | match |
|---|---|
| kept (bar set) | 35 of 36 = 97.2% PASS |
| excluded (informational) | 23 of 23 = 100% |
| all 59 (informational) | 58 of 59 = 98.3% |
Kept per sweep: 320/0 4 of 4, 320/45 7 of 7, 320/90 6 of 7, 800/0 7 of 7, 800/45 6 of 6, 800/90 5 of 5.
Every mismatching cell (one): range 320, victim yaw 90 (gait yaw 40.2), end z +16.27 above the victim origin, oracle left arm (4), sim head. KEPT. The oracle sweep's next sample up at this sweep missed (+24 and up: no hit), so the sim head boxes reach below the oracle's arm/head boundary here. One cell: not a result about the head box on its own.

## Pose check (condition c)
Sim inputs from the log: gait yaw = vgyaw, blend0 = vb0 (181), angles.x = vang.x (0), gait sequence = vgait (1), body class = default onehanded (the pinned victim holds the spawn glock; both stock sidearms share the class), aim frame = vframe, standing, feet = vorg z minus 36. Not equal by construction: b1 (blend1) is not logged by DUZHIT, so b1 = 127 (level aim, victim pitch 0) is INFERRED. Sensitivity, same cells: b1 100 and b1 154 both give kept 35 of 36 (97.2%), all 59 57 of 59; frame 0 instead of vframe gives kept 35 of 36, all 59 58 of 59. So the pass does not depend on b1 within 100-154 or on the aim frame in this set. Tolerance named: the pose is taken as equal to the oracle's for b0, gait yaw, angles.x, seq and frame exactly as logged (to the logged precision, 0.001 deg for yaw), and b1 within the tested 100-154. vseq 19 is a logged constant; the sim has no seq-19 input, its class comes from the weapon.

## Mutation proof (condition e, local only, not committed; damage.ts restored byte for byte)
- Swap the LIVE_GROUP labels arms and legs (4/5 <-> 6/7): kept 1 of 36 = 2.8% (all 59: 12 of 59). Red.
- Swap head and chest (1 <-> 2): kept 34 of 36 = 94.4%, still above the bar; all 59: 52 of 59 = 88.1%. NOT red on the bar set. The kept set holds 2 head cells and 0 chest cells, so the bar is blind to head and chest labeling. Those cells are mostly in the excluded set (informational above).
So the bar proves legs/arms labeling and is weak for head, chest and stomach.

## Limits
- One shot per cell, 6 u steps; the kept set is almost all legs; chest and stomach boundaries are not tested by the bar set (they need the 1-2 u follow-up sweep across +0..+25 named in #730).
- Standing pose, glock victim, gait yaw 37.9 / 40.2 / -322.1 only.
- Sim has no world in this run (no walls); the ray is a free line through the victim.
