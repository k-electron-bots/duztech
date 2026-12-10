# Stage 1 end-of-command pose sidecars (1.344)

Two fixed 10 ms Glock duel cells only: s2-l2 and s6-l2. Each pose sidecar includes both entities at the end of their own consumed command, adjacent to the original out.csv sample. These are raw referee readings, not injected runs or parity results. Both cells remain quarantined in the existing table.

The probe runner used ReGameDLL on retail HLDS with read-only `DUZ_POSE=<path>` instrumentation in `DuzDuelExec2` (`cs.so` MD5 `de12d54a856d907475dd3d1552b03692`). The logger emits the exact original out.csv row key before increment, independently counts consumed commands per entity, and reads raw engine members to nine significant digits. It writes a separate CSV, without changing the commands, RNG, or the original output files. Both entities' out.csv hashes matched each cell's two instrumented runs, an uninstrumented control, and the already committed captures. The committed out.csv files are not duplicated here.

| Cell | Rows per entity | out1 raw MD5 (r1 = r2 = control = committed) | out2 raw MD5 (same) |
| --- | ---: | --- | --- |
| s2-l2 | 4521 | `e12561adbc1c68109b611c5c46b53817` | `22e98153247bc43de295b8669c5c9941` |
| s6-l2 | 4402 | `ae4a6a1a1a9a250aff201736c4e6d85e` | `e107c7467bf3e574bc4ee90588fcbac3` |

The state columns follow `POSE_CSV_HEADER` in `test/support/resync-pose.ts`. Match `(ent,row)` directly to out.csv; `cmd_index == row` throughout. `time` is the end-of-command sample clock, not the in-command event clock. Raw earlier gait origin is in engine hull-center coordinates. Treat `frame` and `anim_time` as separate fields; a single frame cannot establish flinch command age.

| Cell | r1 sidecar raw MD5 | r2 sidecar raw MD5 | r1 event log raw MD5 | Different frame fields |
| --- | --- | --- | --- | ---: |
| s2-l2 | `b01758f1cc9fb5a3dfea49aff34196f5` | `da95fc6361defda9c429292fca6fc2dd` | `b6d0306b547e13efaa7120370b8cf076` | 212 / 9042 |
| s6-l2 | `6dbf916ecd932b4d2600c2611372315f` | `e3e7c50f5be2d5919cb069a5054b50e3` | `d4c766e1b219380e773c40939c4540d0` | 220 / 8804 |

Only `frame` differs between repeats; all other fields are byte-identical. The probe runner attributed the initial frame differences to free-running animation before the grid begins, not to an out.csv difference. Both repeats preserve the raw values. The r1 event logs are separate context to map damage and flinch transitions, not replacements for stage1-capture logs. This fixture change neither arms the pose seam nor asserts a corrected cell status.

## Outcome (opt-in diagnostic, judge-invited ledger note)

With the adapter merged (b6bcdfec), the opt-in continuation diagnostic on these sidecars read:

- s2-l2: the 5 + overflow resync collapses to a single row-861 health injection (9870 vs 9869 at the shot); the gait-only ablation agrees. The post-861 cascade is pose-driven. The cell stays quarantined.
- s6-l2: the same injection set leaves the cell unchanged (first difference remains row 812: health 9765 vs 9837; punchx rows 1036-1039), consistent with the measured continuous float32-origin drift. The cell stays quarantined.

These readings are diagnostic-only: they do not arm the pose seam by default and assert no corrected cell status.
