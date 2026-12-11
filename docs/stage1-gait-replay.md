# Stage-1 gait replay artifact (float32-origin class)

Engine-semantics gait replay: `packages/sim/test/support/gait-replay.ts`, assertions in
`packages/sim/test/gait-replay.test.ts`. StudioEstimateGait + CalculateYawBlend
(player.cpp:9004-9085 and 9124-9179 at ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839,
real_t = float), driven only by the rig's own capture: out2 csv origins and view yaw
reconstructed as float32 from their 4-decimal prints, spawn-seeded (m_flGaityaw = 0,
m_flYawModifier = 0, m_prevgaitorigin = rig pre-teleport origin, player.cpp:5796-5798).
Pair by INDEX; the rig value is the oracle.

Verdicts (spawn-seeded replay vs every rig DUZPOSE print in the cell):

| cell | prints | verdict |
| s6-l2 | 8/8 | MEASURED float32-origin (first gait-yaw difference at row 726; +-90 band split at row 750 vs 759) |
| s2-l2 | 14/14 | MEASURED float32-origin (reproduces row 106, the cell's first gait-yaw delta) |
| s4-l4 | 28/28 | MEASURED float32-origin |
| s3-l3 | 14/14 | MEASURED float32-origin (incl. wrap row 599) |
| s7-l2 | 27/27 | MEASURED float32-origin (incl. wrap row 2188: rig gy exactly 90.00000, replay exactly 90.0, the dx=0 quantization signature) |
| s1-l2 | 33/33 | MEASURED float32-origin (incl. wrap row 1139) |
| s7-l1 | 28/28 | MEASURED float32-origin (incl. wrap row 616) |
| s7-l4 | 23/24 | wrap row 140 reproduces; one residual at row 3285 (root MEASURED, below) |

Path-2 resync diagnostics (opt-in, diagnostic-only; adapter merged b6bcdfec):

| cell | injection | result | reading |
| s2-l2 | 5 + overflow resync collapses to a single row-861 health injection (9870 vs 9869 at the shot) | downstream trajectory reproduces; gait-only ablation agrees | the post-861 cascade is pose-driven; the gait-only ablation reproduces the collapse, so the gait state carries it and flinch/frame are not credited |
| s6-l2 | same 5 + overflow set | cell unchanged; first difference remains row 812 (health 9765 vs 9837; punchx rows 1036-1039) | consistent with the measured continuous float32-origin drift; pose transfer does not repair it |

Both cells stay quarantined. The diagnostics are opt-in, change no default status, and are
not a reclassification: s2-l2 remains the parked float32-origin class at 861:punchx, and
s6-l2 remains drift-bound at its measured first difference.

The wrap class folds into the float32-origin class: all five wrap rows (s1-l2 1139, s7-l4 140,
s3-l3 599, s7-l1 616, s7-l2 2188) reproduce. The rig's exact +-90 values are atan2(dy, 0) on
the engine's float32 origin grid; the sim carries sub-ulp float64 drift. No unwind-branch
source read was needed; the failing-first pins are dropped per the judge.

s7-l4 row-3285 residual: 0.2995 deg at the end of a 1269-row print-free span containing
two +17.96 z capture teleports and repeated +-5 band crossings under aim jitter. Root
MEASURED by the authorized probe capture (stage1-pose s7-l4 sidecar, at-shot FireBullets3
victim poses, gait-order record): the shot (attacker row 3285) reads the victim's true
end-of-row-3284 state (victim row-3285 updates at orders 81/82, after the shot's order 78;
all 110 shots equal their keyed sidecar state exactly), ruling out a per-entity
update-order edge. The replay first departs at row 3218: the victim's displacement crosses
the 5 u/s StudioEstimateGait movement threshold (player.cpp:9027-9031 at 1f16a7f); the
engine takes the not-moving turn branch (sidecar gmov 0, step -3.1444 deg) while the
4-decimal reconstructed displacement (0.05005 units/10 ms) keeps the replay in the atan2
branch, pinned at exactly -90. The ~3.14 deg gap decays over the following climb (82
rows) and reconverges at row 3300; the shot lands mid-decay with 0.2995 deg remaining.
The class folds into float32-origin input precision at a decision edge. Verdict
unchanged: 23/24. All other prints in the cell reproduce to print precision.

s6-l2 decisive rows (engine replay vs sim vs rig; full series in the lane-run log):

| anchor row | eng replay gy (ym) | sim gy (ym) | note |
| 720 | 127.44363 (0) | 127.44363 (0) | seed; rig print 127.44363 ym 0 |
| 725 | -90.0000000 | -90.0000000 | first walk frame, dx = 0 both sides |
| 726 | -90.0000000 | -90.0062225 | FIRST difference: sim float64 x-drift 1.7e-5, engine dx = 0 (1 float32 ulp at x -1929.99 is 1.22e-4) |
| 743-745 | 90.0000000 | 89.9941751 | engine x pinned on one grid point -> atan2(dy, 0) = exactly 90 |
| 750 | 90.0000000 (0) | 93.1442423 (3.5) | viewYaw 179.99609375: sim flYaw 90.0019187 > 90 -> climb; eng 89.99609375 < 90 -> no flip |
| 758 | 90.0000000 (0) | 114.6770385 (3.5) | eng flYaw exactly 90.0; strict > 90 false -> still no flip |
| 759 | 93.1513672 (3.5) | 116.9647094 (3.5) | viewYaw peaks 180.0390625 -> engine enters the climb, 9 frames late |
| 776 | 132.6027193 (3.5) | 145.5979705 (3.5) | rig print at t=207.77: gy 132.60271, ym 3.5, blend0 60 - replay exact |

Port ruling (judge): NOT PORTED. A float32 position integrator is not a gait fix; it is the
parked fround-spike class. Cells keep counting as divergent. Revisit trigger: the float32
origin class is the main residual after the clip, punchx and vy classes.
