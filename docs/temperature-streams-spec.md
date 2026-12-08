# Temperature streams: seeded variation for sim-vs-reference duels (spec v2)

Status: spec only. No code, no captures, no heavy runs. Starts after the glock PRs are open. v2 folds in the judge's rulings of Dec 7 9:08 PM. Direction (owner, Dec 7 9:07 PM): add "temperature" to the sims as long as it is consistent between the reference side and duztech; each seed and level is a new match played on the reference side and replayed on duztech until parity. Labels: [R] already true in the repo, [D] design fixed here a priori, [J] judge ruling, [U] unknown.

## 1. Stream format and consistency [J]
- A stream is the duel input CSV, no header, one row per command: `fwd,side,up,btn,pitch,yaw,msec,sel,seed` [R] (btn: IN_ATTACK 1, IN_JUMP 2, IN_DUCK 4, IN_ATTACK2 2048; sel 0 none, 1 knife, 10+n nth give-list weapon; seed >= 0 is the per-command random seed override, DUZ_SEED path). One file per client per cell, plus a manifest row: generator version, (scenario, seed, level), msec, sha256 of each file.
- The file is frozen before either engine reads it. Both sides consume the same bytes through the same parser. Consistency test: equal sha256 on both sides. A mismatch is a harness error, not a divergence.
- Open-loop at replay: the stream never reads game state while a match runs. The generator MAY read a logged reference state log once while generating (for example aim at where the enemy was), baked into the file. Pure closed-loop is rejected.
- No engine draws random numbers from the generator, and the generator has no engine state. The per-command seed column is generated too, so spread draws are fixed by the file.

## 2. Generator bars (a priori) [J]
1. Integer PRNG only (xorshift64* or PCG32; no float state). One sub-stream per channel (aim, timing, movement, fire, switch), seeded from a hash of scenario, seed and channel name. Same seed gives a byte-identical file on any machine.
2. Angles are multiples of 2^-8 degree (k/256), written with 8 decimals so the text is exact (a multiple of 2^-8 below 360 is exact in float32). Pitch within +-89. Yaw normalized to (-180, 180].
3. Two generator runs give byte-identical files; checked in the PR that adds the generator (the test regenerates and compares the hash).
4. Level 0 reproduces the committed scripted duel input (P1 cell) byte for byte (sha256 pin), and its existing NO_DIVERGENCE result is unchanged.
5. Rig repeatability n = 2 (byte-identical CSV and events with real-time fields dropped) before any sim comparison of a cell. A cell whose repeat differs is quarantined and its cause (an unseeded engine random source) goes to path 2's RNG inventory; it is not compared and not tuned around.
6. Primary msec 10. Secondary 40 and 50, on a subset (section 6).

## 3. Temperature ladder (amplitudes fixed now, never changed after results) [D]
Five levels, L = 5. Each level raises named maxima; draws within a level are uniform on [0, max] unless stated. Values below are the maxima at that level.

| channel | L0 | L1 | L2 | L3 | L4 |
|---|---|---|---|---|---|
| aim jitter, yaw sigma (deg), smoothed first order 50 ms | 0 | 0.25 | 0.5 | 1.0 | 1.5 |
| aim jitter, pitch sigma (deg) | 0 | 0.15 | 0.35 | 0.7 | 1.0 |
| reaction delay spread before an action (ms, multiple of msec) | 0 | 50 | 120 | 200 | 300 |
| strafe, jump, duck, crouch-walk switch rate (events per second) | 0 | 0.3 | 0.7 | 1.2 | 2.0 |
| fire pattern: burst length 1..k, trigger gap (ms) | scripted | 1, 0..100 | 1..2, 0..200 | 1..3, 0..300 | 1..4, 0..400 |
| weapon switch rate (per 10 s, incl. knife) | 0 | 0.5 | 1 | 2 | 3 |
| reload rate (per 10 s, when the clip is not full by script count) | 0 | 0.5 | 1 | 1.5 | 2 |
| engagement order: first-action offset between clients (ms) | scripted | 100 | 250 | 400 | 500 |

In-scope actions only: weapons m4a1, awp, usp, glock18, knife; no buy, no use, no grenade; this map only. Water and falls are allowed (no safe box). Drowning is not implemented and knockback is a separate open row: matches that reach them end with a divergence that goes to the ledger as OPEN, not tuned. Reload uses the reload button bit [U: confirm the bit and the harness support before the generator ships]. Match length: 2000 rows at 10 ms unless a client dies, identical for both clients.

## 4. Resync (sims lane builds this) [J]
Purpose: after the first divergence the rest of a match is meaningless. Resync injects the reference side's logged state into the sim at the first-divergence tick and continues, to find the next independent divergence.
- Inject at the first divergence tick: position, velocity, flags, health, armor, weapon timers (next primary, next secondary, next attack), ammo (clip and reserve), punch, pose state (gait yaw, aim blends, aim frame, flinch sequence and command index). The reference side is the reference and is never re-pinned.
- Every resync is a ledger line (tick, the quantity that diverged, the value pair), written by parity from the tool text.
- Bad-bar rule [D]: N = 5 resyncs per match. A match with more than 5 resyncs is quarantined with its first-divergence list. It is not tuned and not counted as parity.
- The resync tool is a test tool: it is off by default and cannot change src behavior when off.

## 5. Coverage by class [J]
Each stream class is tagged with the ledger quantity classes it exercises: fire cycle, reload, deploy and switch, duck and jump, fall damage, flinch (head and gut), punch, hit groups, armor. The report per level lists events per class (counted from the reference event log and the output CSV). A class with zero events in a set is reported as not covered; a clean diff on an uncovered class is never read as parity.

## 6. The 100% parity definition [J]
- S = 20 seeds x L = 5 levels = 100 cells at msec 10 (primary). Secondary: S = 5 seeds x L = 5 levels = 25 cells at msec 40 and 25 at msec 50.
- A cell passes when the match ends with no first divergence outside DELIBERATE ledger rows, per quantity bar, and zero open resyncs.
- Reported per cell in a table (seed, level, msec, rows, shots, hits, resyncs, first divergence or none, classes covered). No percentages without the cell table.
- Quarantined cells (repeat failed, resync bad bar, harness mismatch) are listed separately and do not count as passes.

## 7. Work split
- Sims lane: generator and its tests (bars in section 2), manifest and hashes, the scenario table (start positions, give-list), resync tool and its ledger text line, diff-loop wiring. Light runs, one match at a time, nice'd.
- Path 2: run a stream file as an input (no rig change for the existing columns), repeat n = 2, commit outputs, RNG inventory of unseeded engine sources.
- Judge: review this spec before path 2 starts; rule on the ladder, S, L and N.

## 8. Open items
1. Reload and weapon-switch button and select codes: confirm what the rig harness executes [U].
2. Scenario start positions that make contact likely at each level (open-loop aim cannot track): chosen with the reference side's logged state when generating [J].
3. Falls and water are in scope for streams but their ledger rows stay OPEN until implemented or ruled deliberate.
