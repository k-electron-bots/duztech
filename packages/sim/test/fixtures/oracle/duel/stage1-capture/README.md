# stage1-capture: rig captures of the 40 Stage 1 cells, n=2 each (2026-12-08, cs.so 8d4c461eb157adbb7efec86fad23b69d)

Rig: ReGameDLL source build on retail HLDS, map aim_duztec, `bot_add` creation, AI skipped under DUZ_DUEL, no bot AI; stream-driven fake clients. Weapon state set and recorded (DUZSETUP lines in each server log; the logs are not committed, the setup is in the env above): ent1 `weapon_glock18` (T, hp 100, -2499.99,-987.99,-27.9688, yaw 0, armor 0), ent2 `weapon_usp` (CT, hp 9999, -1929.99,-987.99,-27.9688, yaw 180, armor 0), the p1-glock-v2 setup env. Patch: committed `../rig-duel.patch.txt` (8d4c461e hunks), nothing new. Staging box only: no result here is map-wide parity.

## Inputs (bar 3)
The 80 stream CSVs are NOT committed (size guard). They were regenerated from the committed generator (`test/support/stage1.ts` + `streams.ts`) and checked before any capture: `stage1Manifest()` deep-equals `fixtures/streams/stage1/manifest.json` AND each regenerated file's sha256 equals its manifest row (80/80). Cell seed reaches the rig as DUZ_CELLSEED from the `-s<seed>` in the cell id (same rule as run-duel.sh); stream column 9 also carries the seed.

## Files (cell id `p1-glock-v2-s<seed>-l<level>-m10`, run `-r1`)
- `<id>-r1.out1.csv.gz` (shooter ent1), `<id>-r1.out2.csv.gz` (victim ent2): full rig out csv, gzip -9 -n. Columns incl. punchx/punchy (recorded, see below).
- `<id>-r1.events.txt`: DUZFB/DUZDMG/DUZKILL/DUZKICK/DUZHITF/DUZPOSE lines of the server log (`frame=` stripped from DUZPOSE; DUZSETUP/DUZSTART dropped, they carry engine time).
- r2 files are NOT committed. The r2 out csv and events files are byte-identical to their r1 files (verified on all 40 cells). The srv logs are NOT committed (size ruling) and are NOT identical r1 vs r2: they differ on all 40 cells because they carry engine time; they prove nothing about repeatability. `md5sums-raw.txt` lists the md5 of the RAW (uncompressed) r1 and r2 out csv and events files (identity checkable: `md5sum` of a gunzip'd r1 csv equals both lines) and the srv log md5s for reference only (those files are not committed).
- `md5sums.txt` (committed files, excludes itself), `s1-summary.csv` (per-cell verdict), `s1-an.py.txt` (analyzer), `drive.sh.txt` + `run-duel-s1.sh.txt` (driver).
- Driver note: `run-duel-s1.sh` is run-duel.sh with the same hlds command line and console script; only the end-of-run wait differs (polls the out files until rows+1 lines each, max 600 s, then 3 s, then `status; quit`) because cells reach 7103 rows, beyond run-duel's fixed 110 s timeout.

## Repeatability (MEASURED, spec 11 as amended): n=2 on every cell
40 cells x 2 runs = 80 runs, 0 Segmentation, every out file has the full row count (script rows + header). r1 vs r2: **40/40 cells IDENTICAL**: out1 and out2 byte-identical on all 80 file pairs INCLUDING the time column (stricter than the time-column-excluded rule), events identical as exact strings. **0 quarantined**, nothing goes to the RNG inventory from this pass. Run order: all 40 r1, then all 40 r2, one hlds at a time. Limit: n=2 shows these runs agree, not that the harness is deterministic across other epochs (standing-victim idle poses are epoch-fragile per the containment-cell README; the victim here is idle b, so a cross-epoch re-capture could differ and should be recognized by the at-hit DUZPOSE lines).

## Punch
punchx/punchy columns are recorded live. Victim (out2) nonzero punch rows: 38 of 40 cells (per-cell count in `s1-summary.csv`, col `victim_punch_nonzero_rows`). Two cells have none, each explained from the events: `s5-l3` has 1 hit in total (quiet), `s6-l0` has 14 hits, all in hit groups 4, 5, 6 (arms/legs write no punch, per ../p1-glock-v2/README).

## Quiet bar (9D: hits < 10 OR hit groups < 3), hits = DUZDMG lines with victim=2
2 cells quiet, reported separately and not counted: `s5-l3` (1 hit, 1 group), `s6-l4` (8 hits, 2 groups). 38 counted. `s6-l0` is counted (14 hits, 3 groups) with zero punch rows. Per-cell hits/groups in `s1-summary.csv`.

## Limits
glock18/usp semi-auto + burst only (m4a1 auto-fire waits for the pinned-draw build, spec 12.2). Not-built channels (engagement order, weapon switch, reload) are out of scope. No sim comparison, no bounds, no ledger rows here. Quiet/zero-punch classification uses the rig events only.

## Quarantine note: s2-l2 injection count (reload-gate PR, judge 12-10)

s2-l2 stays quarantined with the same first divergence (861:punchx, ent2; the parked float32-origin class, not routed). Its resync injection count moved 3 -> 5 at the reload-gate re-scope PR (head dea328b6, stage1 table re-run): the level-triggered secondary branch changes post-injection trajectories downstream of the same first divergence. Accepted by the judge as recorded; the quarantine stands. The path-2 opt-in diagnostic (stage1-pose sidecars, adapter b6bcdfec) reads the post-861 cascade as pose-driven: a single row-861 health injection (9870 vs 9869 at the shot) reproduces the downstream trajectory and the gait-only ablation agrees. Diagnostic-only; the quarantine stands. Table: s1-postfix-table.md at dea328b6.
