# Oracle hit-group fine sweep vs sim (follow-up to #758)

**PASS-NARROW, floor NOT reached.** The bar is a 90% group match on kept cells, with at least 10 kept cells in EACH of head, chest, stomach. Match: 67 of 69 kept = 97.1%. Floor: head 14 kept (met), stomach 1 kept (short), chest 0 kept (short). Legs and arms do not count to the floor. The floor was not lowered. Head-chest swap mutant: red (kept 54 of 69 = 78.3%). Chest-stomach swap mutant: NOT red (95.7%), so the bar still cannot see chest or stomach labeling.
Evidence: MEASURED-sim vs VERIFIED oracle (ReGameDLL source build on retail HLDS, map aim_duztec). Pose is now VERIFIED: the rig logs blend1 and it was 127 on all 181 cells.

## Capture
- Rig change, logging only: DUZHIT now also prints `vb1` (pev->blending[1]). Diff: fixtures/oracle/hitgroup-sweep/fine/rig-duzhit-vb1.diff. cs.so md5 f14d86f69e5c18639afce1e541eb74cc -> ada4671504fdc4febdfadd42a38a5323. The hunk is DUZ_HIT-gated, natural runs unchanged.
- Weapon state: DUZ_WSTATE=0 (spawn glock, victim and attacker), DUZ_HIT=1, victim pinned at -1152,-896,-27.9688, victim hp 100000, pitch 0, DUZ_2BOTS=1, DUZ_BOTSTOP=1, DUZ_T0=24, one hlds at a time.
- Grid: ranges 320 and 800 u, victim yaw 0/45/90, aim z 1 u steps from -3 to +28 above the victim origin (shot pitch = atan2(16.97 - dz, range)), runs a (-3..14, 18 shots) and b (15..28, 14 shots). 12 runs, 192 shots, 181 hits, 11 no-hit (all above the head top). One shot per cell. Gait yaw per sweep: 0 -> -322.125, 45 -> 37.875, 90 -> 40.2/40.7 (varies per run), blend0 181/117/57.
- Source: DUZHIT at regamedll/dlls/player.cpp:700 (rig hunk 35). Scripts: sweep-drive.sh.txt, sweep-all2.sh.txt, sweepgen.py.txt. Raw: hit-*.txt, in-*.csv, run-status.txt.

## Cells and bar (same rule as #758, a priori)
- Ray from attacker origin + 16.97 to the logged trace end; sim call traceShot with no geometry (harness hgc.test.ts.txt, b1 = the logged vb1). Pass = sim group equals the oracle group with left/right collapsed. No hit counts as a mismatch.
- Boundary rule: a and b merged per (range, yaw), sorted by end z, midpoint of adjacent samples with different oracle groups, a cell within 3 u of a midpoint is excluded. Builder: mk.py.txt, output cells.json.

## Result
| set | match |
|---|---|
| kept (bar set) | 67 of 69 = 97.1% |
| excluded (informational) | 112 of 112 |
| all 181 | 179 of 181 = 98.9% |
Kept per sweep (n, mismatches): 320/0 11 (1), 320/45 9 (0), 320/90 12 (1), 800/0 10 (0), 800/45 14 (0), 800/90 13 (0). Per-run spread: the two mismatches sit in two different sweeps; the other four sweeps are 100%.
Kept by oracle group (match of n): head 13 of 14, chest 0 of 0, stomach 1 of 1, arms 50 of 51, legs 3 of 3. All cells by oracle group: head 27 of 28, chest 15 of 15, stomach 31 of 31, arms 86 of 87, legs 20 of 20.
Mismatches (both KEPT):
1. range 320, victim yaw 0, end z +25.21: oracle head, sim no hit. Top edge of the head silhouette.
2. range 320, victim yaw 90, end z +16.27: oracle left arm, sim head. The same cell as in #758, repeated with b1 logged (127). Same place, so it is a repeat of the defect-candidate: ledger row n=1 stays a candidate, edge-of-silhouette suspected, now seen again at the same sample but only one cell, so still no action. Parity decides whether to open a row.

## Why the floor is out of reach
The head band is wide enough (14 kept). Chest (15 cells, 0 kept) and stomach (31 cells, 1 kept) sit in narrow bands between boundaries, and the 3 u exclusion removes all but one of them. A 1 u grid cannot give 10 kept cells in a band narrower than about 7 u. Reaching the floor needs a finer a-priori rule (for example, a smaller exclusion band) or a finer grid with several shots per z. Not done here; the judge decides.

## Mutation proofs (local only, damage.ts restored byte for byte, git status clean)
| mutant | kept | all 181 |
|---|---|---|
| head <-> chest | 54 of 69 = 78.3% RED | 137 |
| head <-> stomach | 53 of 69 = 76.8% RED | 121 |
| chest <-> stomach | 66 of 69 = 95.7% NOT red | 133 |
Outputs: out-mut-*.json/.txt.

## Pose sensitivity (b1 override, same cells)
Logged b1 = 127: 67 of 69. b1 100: 69 of 69 (100%). b1 154: 61 of 69 = 88.4% (below 90). The real value is 127 on every cell, so the b1 154 number is a what-if, not a result. Files out-b1-*.

## Limits
Standing pose, glock, one shot per cell, pitch 0 victim, three gait yaws, no world geometry.

## Rig diff record
The vb1 change is listed against base 1f16a7f2 (the documented rig source state, /tmp/rig-diff-20261207b.diff lineage). Hunk class: log only (DUZHIT printf, DUZ_HIT-gated, adds one field). cs.so md5 ada4671504fdc4febdfadd42a38a5323.
