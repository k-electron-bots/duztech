# Stage 1 end-of-command pose sidecars (1.344)

Three fixed 10 ms Glock duel cells: s2-l2 and s6-l2 (below), and s7-l4 (probe capture, see the s7-l4 section). Each pose sidecar includes both entities at the end of their own consumed command, adjacent to the original out.csv sample. These are raw referee readings, not injected runs or parity results. s2-l2 and s6-l2 remain quarantined in the existing table.

The probe runner used ReGameDLL on retail HLDS with read-only `DUZ_POSE=<path>` instrumentation in `DuzDuelExec2` (`cs.so` MD5 `de12d54a856d907475dd3d1552b03692`). The logger emits the exact original out.csv row key before increment, independently counts consumed commands per entity, and reads raw engine members to nine significant digits. It writes a separate CSV, without changing the commands, RNG, or the original output files. Both entities' out.csv hashes matched each cell's two instrumented runs, an uninstrumented control, and the already committed captures. The committed out.csv files are not duplicated here.

| Cell  | Rows per entity | out1 raw MD5 (r1 = r2 = control = committed) | out2 raw MD5 (same)                |
| ----- | --------------: | -------------------------------------------- | ---------------------------------- |
| s2-l2 |            4521 | `e12561adbc1c68109b611c5c46b53817`           | `22e98153247bc43de295b8669c5c9941` |
| s6-l2 |            4402 | `ae4a6a1a1a9a250aff201736c4e6d85e`           | `e107c7467bf3e574bc4ee90588fcbac3` |

The state columns follow `POSE_CSV_HEADER` in `test/support/resync-pose.ts`. Match `(ent,row)` directly to out.csv; `cmd_index == row` throughout. `time` is the end-of-command sample clock, not the in-command event clock. Raw earlier gait origin is in engine hull-center coordinates. Treat `frame` and `anim_time` as separate fields; a single frame cannot establish flinch command age.

| Cell  | r1 sidecar raw MD5                 | r2 sidecar raw MD5                 | r1 event log raw MD5               | Different frame fields |
| ----- | ---------------------------------- | ---------------------------------- | ---------------------------------- | ---------------------: |
| s2-l2 | `b01758f1cc9fb5a3dfea49aff34196f5` | `da95fc6361defda9c429292fca6fc2dd` | `b6d0306b547e13efaa7120370b8cf076` |             212 / 9042 |
| s6-l2 | `6dbf916ecd932b4d2600c2611372315f` | `e3e7c50f5be2d5919cb069a5054b50e3` | `d4c766e1b219380e773c40939c4540d0` |             220 / 8804 |

Only `frame` differs between repeats; all other fields are byte-identical. The probe runner attributed the initial frame differences to free-running animation before the grid begins, not to an out.csv difference. Both repeats preserve the raw values. The r1 event logs are separate context to map damage and flinch transitions, not replacements for stage1-capture logs. This fixture change neither arms the pose seam nor asserts a corrected cell status.

## s7-l4 probe capture (judge-authorized, row-3285 residual)

One cell only: `p1-glock-v2-s7-l4-m10`. Same DUZ_POSE end-of-command sidecar (v1 schema,
both repeats) plus two judge-approved companion CSVs (schema approved with the
`gait_order_at_shot` amendment, reconciled to the fields the read-only DUZFBV/DUZGORD
prints emit; headers in `test/support/pose-probe.ts`, validator `stage1-pose-probe.test.ts`).
Rig `cs.so` MD5 `3ebc7fb48475c0647078ec9191e9635d`.

- `<id>-r1.firepose.csv`: exact at-shot FireBullets3 victim pose at the trace call (110
  shots; ordering seq, both duel row counters, grid time, victim origin / gait yaw / float
  blend to nine significant digits, blending bytes). `gait_order_at_shot` carries the
  global gait-update counter at the trace call: the mechanical discriminator against
  victim updates keyed to `out_row + 1`.
- `<id>-r1.gaitorder.csv`: per-entity gait-update ordering record around
  StudioProcessGait (PostThink PRE/POST), victim rows 3280-3290, both entities, 44 rows;
  `order` shares the firepose counter domain (strictly increasing, shots sit in the gaps).
- `<id>-r1.order.txt`: the raw DUZFBV + DUZGORD print log both companions derive from.
  r2 is byte-identical (raw MD5 `41794522c50924b60b2357e372e52d0b`).
- `<id>-r1.events.txt.gz`: byte-identical to the committed stage1-capture events file
  (raw MD5 `cc8ba5adfc9f6b13995bde3bea351e83`).

Hash neutrality: out1 raw MD5 `7c1cf0bed8bd6f2014198c27d669c3a4` and out2 raw MD5
`c21d0bf3bc50920343527b93276daaa8` (r1 = r2 = control = committed). Sidecar raw MD5s r1
`954a1ac2d8ee942743aacb90f7f00c9b`, r2 `44a83f8b94e14044b5fd591f47ccd7d3`; 6568 rows per
entity, `cmd_index == row` throughout; r1 vs r2 differ only in `frame` (280 / 13136). All
110 at-shot victim poses equal the keyed end-of-command sidecar state exactly, and
`att_row - out_row == 1` on every shot: the attacker is processed one row ahead of the
victim, so a shot during the attacker's command N reads the victim's end-of-command N-1
state. At the row-3285 shot (attacker row 3285, victim row 3284, `gait_order_at_shot` 78)
the victim's row-3285 updates sit at orders 81/82, after the shot: no victim update keyed
to `out_row + 1` precedes the shot, so a per-entity update-order edge is ruled out
(mechanical discriminator). The residual's measured root is recorded in
docs/stage1-gait-replay.md. s7-l4 stays resync-continued; this capture changes no default
status.

## Outcome (opt-in diagnostic, judge-invited ledger note)

With the adapter merged (b6bcdfec), the opt-in continuation diagnostic on these sidecars read:

- s2-l2: the 5 + overflow resync collapses to a single row-861 health injection (9870 vs 9869 at the shot); the gait-only ablation agrees. The post-861 cascade is pose-driven. The cell stays quarantined.
- s6-l2: the same injection set leaves the cell unchanged (first difference remains row 812: health 9765 vs 9837; punchx rows 1036-1039), consistent with the measured continuous float32-origin drift. The cell stays quarantined.

These readings are diagnostic-only: they do not arm the pose seam by default and assert no corrected cell status.

### Additional s0-l3 flinch-wipe exposure (n=2)

Same frozen Stage 1 inputs and weapon state (ent1 Glock18, ent2 USP, no armor). Both instrumented runs and the control match committed out1/out2 byte-for-byte (raw MD5 `d72845cc0914d7e7c6276506eaa4d2bc` and `982c1197020e7f9593d14eccc6f1d40f`); original-format events match the committed 170-line event fixture. The 55-line flinch window and 164-line order trace are byte-identical across repeats. Both raw sidecars pass `parsePoseRows` with 5,358 samples/entity; 250 rows differ only in `frame` outside the decisive sample. `cs.so` MD5 `ce024d470bdbef0ceba90eb6349fa4cd`.

At event time 201.2500, attacker row 125 sees victim row 124 (`DUZFBV`). For ent2, the `SetAnimation` trace records flinch (sequence 19 to 99, activity 3 to 77, gait stays 1) and then jump in the same tick (sequence 99 to 19, activity 77 to 7, gait 1 to 6). PostThink leaves hop in place. The outgoing ent2 sample at row 125 (201.2600) is identical across repeats: gait 6, sequence 19, activity 7, frame 0, and animation time 201.25. The per-row state therefore does not show the intermediate flinch; the call trace does. No cell status change.
