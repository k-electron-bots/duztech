# Stage 1 at-fire pose capture (DUZPOSEF)

Sims, not bots. bot_add creation, AI skipped under DUZ_DUEL, no bot AI. Oracle: ReGameDLL source build on retail HLDS, map aim_duztec, p1-glock-v2, msec 10, same fixture env as stage1-capture (glock18 vs usp, victim hp 9999, armor 0).

## What changed in the rig (MEASURED)

- New read-only print `DUZPOSEF` at the start of FireBullets3, every shot (hit or miss), gated on DUZ_DUEL. For ents 1 and 2 it prints: t, role (shooter/victim by pevAttacker), gaityaw, yawmod, blend0, blend1, frame, seq, gaitseq, ang, org. No existing print or behavior was touched.
- Hunk: `../rig-duel.patch-atfire-hunk.txt` (applies on top of `../rig-duel.patch.txt`, which is kept unchanged). cs.so md5 8d4c461eb157adbb7efec86fad23b69d -> 4460bd2bc66a77c46e2707dfa3a097d1.
- The `frame=` field is a real-time anim counter and is stripped from the events (same as stage1-capture). The raw prints were identical r1 vs r2 apart from frame.

## Neutrality proof (MEASURED, n=1 each, NOT repeatability-measured on its own)

s0-l0 and s5-l4 re-run with the new build: out1/out2 csv md5 equal the committed r1 raw md5s in `../stage1-capture/md5sums-raw.txt`
(s0-l0 out1 7607ba0b.., out2 4e39358b..; s5-l4 out1 58c0e130.., out2 41c4021a..).

## Cells (13, n=2)

s0-l2 s4-l3 s1-l3 s2-l2 s3-l3 s4-l2 s5-l2 s5-l4 s6-l2 s6-l3 s7-l2 s7-l3 (first divergence on an ent2 column in the sims-lane table, origin/sim/stage1 a3390ae4 `s1-sim-report-r1.txt`; this is my reading of "ent2-first", judge to correct) plus s0-l1 (first divergence acc ent1).

## Results

- out1/out2 csv: all 13 cells, r1 and r2, byte-identical to the stage1-capture raw md5s (so csvs are NOT recommitted; see md5sums-raw.txt here, which lists r1 and r2 csv and events md5).
- events (with DUZPOSEF): r1 == r2 byte-identical on all 13 cells (n=2, spread 0). So at-fire pose is per run but reproduced run to run here; it is epoch state like the at-hit DUZPOSE line.
- Only r1 events are committed (gz). r2 events md5 equal r1 in md5sums-raw.txt.
- `drive-atfire.sh` is the driver used (paths are rig-local).
