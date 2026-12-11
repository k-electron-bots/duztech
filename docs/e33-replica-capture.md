# E33(a) replica-side capture (row 1.65), frozen bake

Replica numbers only. No reference light value was read or derived to produce this file; the pair coordinates are the pinned ones (PR #310 table in ADR 0004, final set docs/e33-final-pairs.md, positions immutable) and every number below follows from the frozen constants in packages/sim/src/lightbake.ts. Reproduce and pin: `packages/sim/test/e33-replica-capture.test.ts` (set `E33_OUT=file.json` to dump the full capture). Pass/fail is not judged here: thresholds 2 and 4 need the reference values, which are not part of this file.

## Pairs captured

31 rows: the 24 pairs pinned in PR #310 (ids 1-24) plus the 7 fills (F1-F7) from the accepted verification pass. The final set is 22 pairs (flag F): pinned ids 1, 2, 7, 11, 12, 14, 15, 17, 18, 19-24 and F1-F7. Pairs 3, 4, 5, 6, 8, 9, 10, 13, 16 left the set in the verification pass; they are captured anyway so the original 24 are all covered. Human subset H = {1, 2, 7, 15, 17, 24}.

## Derivation (docs/lighting-spec.md column A against the frozen constants)

Bake value at a face luxel = ambient(n) + SUN_DIRECT * max(0, n . toSun) * visible, toSun = (-1, 0, 0), luxels 16u (lightbake.ts).

| Constant | Value | Column A source |
|---|---|---|
| AMBIENT_SIDE_UP | 72 | +z floors 72.3 |
| AMBIENT_DOWN | 95 | -z faces 95.2 |
| LIT_PEAK | 230 | brightest west-wall luxel |
| SUN_DIRECT | 158 | 230 - 72 |

A probe stands on a +z face (floor or box top). For n = (0, 0, 1): n . toSun = 0, so the direct term is 0 whatever the occlusion, and the value is AMBIENT_SIDE_UP = 72. Only -x faces (west-facing walls) can read above ambient (72 + 158 = 230 when the sun reaches them); -z undersides read 95; every other face reads 72.

## Sampling used (pinned definition, with two INFERRED readings)

- Probe point P = victim feet + (0, 0, 36). Attacker eye E = attacker feet + (0, 0, 53). Standing only (pinned scope).
- Victim light = mean of 9 points at 8u spacing centred on P, each by an R_LightPoint-style straight down-trace to the first face and the bake value at that face.
- INFERRED: "the plane facing the attacker" is not defined in the repo beyond that phrase. Plane A = vertical plane, normal = horizontal attacker-to-victim direction. Plane B = plane perpendicular to the full 3D sight line. Both are captured; they agree on every pair.
- Down-trace points with no face below (the arena edge, pairs 7, 22, 24, F5: victim on the outer edge of the plateau) are dropped from the mean; "n" below is the number of valid points of 9.
- Box seams: the pinned victim coordinates sit exactly on box seams (multiples of 16), so box xy edges are inclusive in the down-trace.

## Victim light (threshold 2 replica input) and ground line (threshold 4 replica input)

Background and ground line are INFERRED definitions, flagged below; the ledger gives the threshold wording but not these two operational definitions.

- Background = the first box face the sight line meets beyond the victim, bake value at that face (INFERRED; the ledger says "victim-to-background luminance ratio" without defining background). Ratio = victim mean / background value.
- Ground line = the line through the victim's feet parallel to the screen horizontal (perpendicular to the horizontal sight direction), sampled every 4u over +-512u by the same down-trace (INFERRED camera model; the fixed cameras are not recorded in the repo). Edges = positions where the value changes along it.

| id | cat | F | H | sight dist | victim A mean (n/9) | victim B mean (n/9) | under probe | background (behind victim, normal, value) | ratio | ground line values | edges |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | A | F | H | 102.61 | 72 (9) | 72 (9) | 72 | 217.29u, (0,0,1), 72 | 1.000 | 72 | none |
| 2 | A | F | H | 1183.92 | 72 (9) | 72 (9) | 72 | 115.1u, (1,0,0), 72 | 1.000 | 72 | none |
| 3 | A |  |  | 985 | 72 (9) | 72 (9) | 72 | none (leaves the boxes) | n/a | 72 | none |
| 4 | A |  |  | 1159.21 | 72 (9) | 72 (9) | 72 | 24.15u, (1,0,0), 72 | 1.000 | 72 | none |
| 5 | A |  |  | 648.62 | 72 (9) | 72 (9) | 72 | 76.56u, (0,0,1), 72 | 1.000 | 72 | none |
| 6 | A |  |  | 1195.46 | 72 (9) | 72 (9) | 72 | 275.39u, (0,0,-1), 95 | 0.758 | 72 | none |
| 7 | B | F | H | 706.7 | 72 (6) | 72 (5) | 72 | none (leaves the boxes) | n/a | 72 | none |
| 8 | B |  |  | 1536.09 | 72 (9) | 72 (9) | 72 | 112.01u, (-1,0,0), 72 | 1.000 | 72 | none |
| 9 | B |  |  | 1546.72 | 72 (9) | 72 (9) | 72 | none (leaves the boxes) | n/a | 72 | none |
| 10 | B |  |  | 1360.85 | 72 (9) | 72 (9) | 72 | 190.62u, (0,0,1), 72 | 1.000 | 72 | none |
| 11 | B | F |  | 1032.11 | 72 (9) | 72 (9) | 72 | 628.94u, (-1,0,0), 72 | 1.000 | 72 | none |
| 12 | B | F |  | 932.01 | 72 (9) | 72 (9) | 72 | 275.65u, (-1,0,0), 72 | 1.000 | 72 | none |
| 13 | C |  |  | 1098.7 | 72 (9) | 72 (9) | 72 | 129.68u, (0,0,1), 72 | 1.000 | 72 | none |
| 14 | C | F |  | 622.85 | 72 (9) | 72 (9) | 72 | 73.52u, (0,0,1), 72 | 1.000 | 72 | none |
| 15 | C | F | H | 1500.15 | 72 (9) | 72 (9) | 72 | 309.81u, (1,0,0), 72 | 1.000 | 72 | none |
| 16 | C |  |  | 551.45 | 72 (9) | 72 (9) | 72 | 82.37u, (0,0,1), 72 | 1.000 | 72 | none |
| 17 | C | F | H | 994.18 | 72 (9) | 72 (9) | 72 | 412.52u, (0,0,1), 72 | 1.000 | 72 | none |
| 18 | C | F |  | 1632.58 | 72 (9) | 72 (9) | 72 | 185.52u, (1,0,0), 72 | 1.000 | 72 | none |
| 19 | D | F |  | 1586.78 | 72 (9) | 72 (9) | 72 | 187.29u, (0,0,1), 72 | 1.000 | 72 | none |
| 20 | D | F |  | 1671.96 | 72 (9) | 72 (9) | 72 | 121.91u, (1,0,0), 72 | 1.000 | 72 | none |
| 21 | D | F |  | 1603.93 | 72 (9) | 72 (9) | 72 | 54.68u, (0,-1,0), 72 | 1.000 | 72 | none |
| 22 | D | F |  | 1889.97 | 72 (6) | 72 (5) | 72 | none (leaves the boxes) | n/a | 72 | none |
| 23 | D | F |  | 1587.99 | 72 (9) | 72 (9) | 72 | 115.79u, (-1,0,0), 72 | 1.000 | 72 | none |
| 24 | D | F | H | 1909.92 | 72 (6) | 72 (5) | 72 | none (leaves the boxes) | n/a | 72 | none |
| F1 | A | F |  | 422.84 | 72 (9) | 72 (9) | 72 | 120.81u, (0,1,0), 72 | 1.000 | 72 | none |
| F2 | A | F |  | 1169.96 | 72 (9) | 72 (9) | 72 | 420.45u, (1,0,0), 72 | 1.000 | 72 | none |
| F3 | A | F |  | 901.02 | 72 (9) | 72 (9) | 72 | 112.63u, (-1,0,0), 72 | 1.000 | 72 | none |
| F4 | A | F |  | 689.51 | 72 (9) | 72 (9) | 72 | 51.71u, (0,-1,0), 72 | 1.000 | 72 | none |
| F5 | B | F |  | 1832.76 | 72 (6) | 72 (5) | 72 | none (leaves the boxes) | n/a | 72 | none |
| F6 | B | F |  | 1562.53 | 72 (9) | 72 (9) | 72 | 238.91u, (-1,0,0), 72 | 1.000 | 72 | none |
| F7 | B | F |  | 1778.31 | 72 (9) | 72 (9) | 72 | 203.77u, (0,-1,0), 72 | 1.000 | 72 | none |

Result for this section: the replica reads 72 at every victim probe on all 31 pairs (both plane readings), and the ground line through every victim is the single value 72 with no edge. Floors and box tops never receive direct sun under the horizontal sun (n . toSun = 0), so the bake has no floor shade and no floor shade edge anywhere. The only background values other than 72 are pair 6 (an underside, 95, ratio 0.758). The reference side, per column A, has floors from 7 to 101 with hard shadow edges, and the signed-off derivation put the pair victims between 63.6 and 98.3. The comparison is for the judge once reference values are available; this file only records what the frozen bake gives. This is the "flat ambient does not model deep floor shade" limit already recorded with the frozen constants, now with its size on the probe set. No retune follows from it.

## Hull check (replica shot trace)

Sim shot trace (`traceShot`, arena world, one standing victim body, hull centre feet+36) from E to P, victim facing the attacker (yaw = atan2 of the attacker offset). "World blocks sight" is the arena world trace with no body: false on all 31 pairs, so the line of sight the pairs were selected with (box test) agrees with the sim's world. Grid hits = how many of the nine plane-A grid points the same trace from E also lands on the victim. Yaw sweep = hit group at P for victim yaw 0, 45, 90, 200 (the earlier throwaway check used these four).

| id | centre hit (face yaw) | group | grid hits (of 9) | yaw 0 | 45 | 90 | 200 |
|---|---|---|---|---|---|---|---|
| 1 | player | arms | 8 | stomach | arms | stomach | stomach |
| 2 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 3 | player | stomach | 7 | stomach | stomach | stomach | stomach |
| 4 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 5 | player | arms | 9 | arms | chest | stomach | stomach |
| 6 | player | stomach | 5 | stomach | stomach | stomach | stomach |
| 7 | player | stomach | 8 | stomach | stomach | legs | stomach |
| 8 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 9 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 10 | player | arms | 8 | stomach | stomach | stomach | stomach |
| 11 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 12 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 13 | player | arms | 8 | stomach | stomach | stomach | arms |
| 14 | player | arms | 9 | stomach | stomach | stomach | arms |
| 15 | player | arms | 8 | arms | stomach | stomach | stomach |
| 16 | player | arms | 9 | chest | stomach | stomach | stomach |
| 17 | player | arms | 8 | stomach | stomach | stomach | stomach |
| 18 | player | arms | 8 | stomach | stomach | stomach | stomach |
| 19 | player | arms | 8 | stomach | stomach | stomach | stomach |
| 20 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 21 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 22 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| 23 | player | arms | 8 | stomach | stomach | stomach | stomach |
| 24 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F1 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F2 | player | arms | 8 | stomach | stomach | stomach | stomach |
| F3 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F4 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F5 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F6 | player | stomach | 8 | stomach | stomach | stomach | stomach |
| F7 | player | stomach | 8 | stomach | stomach | stomach | stomach |

Result for this section: every probe is on the victim hull on all 31 pairs. With the victim facing the attacker the probe at feet+36 lands on 19 "stomach", 12 "arms". The arms are a separate hitgroup whose boxes guard the chest from the front, so "the probe is inside the stomach box" from the earlier throwaway check does not hold for every facing: it holds for the yaw sweep columns that show stomach and not for the face-the-attacker view on the "arms" pairs. Grid points land on the victim 5 to 9 times of 9. The replica boxes are [U] anatomical splits, so this confirms the replica hull only, not the reference binary.

## What is not in this file

- Reference values (threshold 2 and 4 comparisons need them; derived values stay private and uncommitted).
- Thresholds 1 and 3 (visibility flips and rater detection rate), which wait on E33(b).
- Camera poses and screen projection for threshold 4: the replica side here is the along-line profile on the ground plane, not a projected screen edge.
- Any claim on how the reference sampler framed "the plane facing the attacker": the two readings are shown so the judge can rule which one the reference derivation used.
