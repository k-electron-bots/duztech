# Stage 1 streams: 40 cells, glock/usp duel, msec 10

Scale plan stage 1 (docs/temperature-streams-spec.md sections 6 and 12; judge 12-08 rulings).

## Grid

S = 8 seeds (0..7, fixed a priori, never changed after seeing results) x L = 5 levels (0..4) = 40 cells.
Cell id `p1-glock-v2-s<seed>-l<level>-m10`; the cell seed lives in the id and the manifest row, not in the
stream files (12.3: headerless).

## Files

Only `manifest.json` and the generator are committed. The 80 CSVs total 12.7 MB, over the judge's ~5 MB size
guard, so path 2 REGENERATES the files from the generator and verifies them against the bar-3 sha256 check
(`test/stage1-manifest.test.ts`, first test: `stage1Manifest()` deep-equals the committed manifest). A sha
mismatch is a harness error, not a divergence (spec section 1: the file is frozen before either engine reads
it; both sides consume the same bytes).

Per cell, per client (`a` = scripted duel base, `b` = idle, yaw 180, facing the shooter), one file:
`fwd,side,up,btn,pitch,yaw,msec,sel,seed` (no header). Both files of a cell carry the same row count; the
shorter is padded with idle rows holding its last view angles (insertion-only, never truncated; the manifest
row's `padded` field records the side).

## Scenario table

All 40 cells use the committed p1-glock setup env that the v2 duel cells reuse (duel/manifest.json):

| field | value                                                |
| ----- | ---------------------------------------------------- |
| give  | a: glock18, b: usp                                   |
| pos a | -2499.99,-987.99,-27.9688, yaw 0, hp 100, armor 0    |
| pos b | -1929.99,-987.99,-27.9688, yaw 180, hp 9999, armor 0 |
| first | a (t)                                                |

Matches stay inside the staging box (spec 9G): no Stage 1 result is map-wide parity (spec 6 wording rule).

## Channels

Built: aim jitter, movement overlay, reaction delay, fire pattern, per-command spread seed (levels 1-4).
NOT built for Stage 1 (a clean Stage 1 result does not cover them): engagement order, weapon switch, reload.

## Rules for the run

- Rig repeatability n = 2 on EVERY Stage 1 cell (spec section 11 [J, 12-08]). A cell whose repeat differs is
  quarantined, goes to path 2's RNG inventory, and is not compared and not tuned around.
- The rig out.csv MUST record punch: the committed scripted-duel capture has punchx/punchy all 0.0000, so
  the punch coverage class cannot be counted from it. Stage 1 captures without real punch values leave the
  punch class uncounted (judge 12-08 read of #959).
- m4a1 auto-fire cells wait for the pinned-draw rig build (spec 12.2); glock/usp semi-auto are fine.
- Quiet bar (9D): fewer than 10 hits OR fewer than 3 hit groups = quiet, reported separately, not counted.
- Every resync is a ledger line; more than 5 resyncs quarantines the match; a resync-continued match is
  never counted as a pass (spec 4/6, judge 12-08 tags from the resync tool).
