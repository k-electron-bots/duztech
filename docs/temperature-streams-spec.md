# Temperature streams: seeded variation for sim-vs-reference duels (spec v3)

Status: spec approved by the judge (Dec 7 9:09 PM); generator v1 and its bar 1-4 tests exist (test/support/streams.ts, test/stream-gen.test.ts); no captures, no heavy runs. v3 folds in the judge's rulings of Dec 7 9:08-9:10 PM (section 9 lists the changes against v2 and wins over any older sentence). Direction (owner, Dec 7 9:07 PM): add "temperature" to the sims as long as it is consistent between the reference side and duztech; each seed and level is a new match played on the reference side and replayed on duztech until parity. Labels: [R] already true in the repo, [D] design fixed here a priori, [J] judge ruling, [U] unknown.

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

In-scope actions only: weapons m4a1, awp, usp, glock18, knife; no buy, no use, no grenade; this map only. Staging: matches start inside a safe box (see section 9, G); later levels allow water and falls. Drowning is not implemented and knockback is a separate open row: matches that reach them end with a divergence that goes to the ledger as OPEN, not tuned. Reload uses the reload button bit [U: confirm the bit and the harness support before the generator ships]. Match length: 2000 rows at 10 ms unless a client dies, identical for both clients.

## 4. Resync (sims lane builds this) [J]
Purpose: after the first divergence the rest of a match is meaningless. Resync injects the reference side's logged state into the sim at the first-divergence tick and continues, to find the next independent divergence.
- Inject at the first divergence tick: position, velocity, flags, health, armor, weapon timers (next primary, next secondary, next attack), ammo (clip and reserve), punch, pose state (gait yaw, aim blends, aim frame, flinch sequence and command index). The reference side is the reference and is never re-pinned.
- Every resync is a ledger line (tick, the quantity that diverged, the value pair), written by parity from the tool text.
- Bad-bar rule [D]: N = 5 resyncs per match. A match with more than 5 resyncs is quarantined with its first-divergence list. It is not tuned and not counted as parity.
- The resync tool is a test tool: it is off by default and cannot change src behavior when off.

## 5. Coverage by class [J]
Each stream class is tagged with the ledger quantity classes it exercises: fire cycle, reload, deploy and switch, duck and jump, fall damage, flinch (head and gut), punch, hit groups, armor. The report per level lists events per class (counted from the reference event log and the output CSV). A class with zero events in a set is reported as not covered; a clean diff on an uncovered class is never read as parity.

## 6. The 100% parity definition [J]
- Start: S = 8 seeds x L = 5 levels (T in {0, 0.25, 0.5, 0.75, 1}) = 40 matches at msec 10, reported per cell, never pooled. S = 20 (100 cells) is a later expansion. Amounts in section 3 are frozen after the first captures.
- A cell passes when the match ends with no first divergence outside DELIBERATE ledger rows, per quantity bar, zero open resyncs, and it is not "quiet" (section 9, D). Only DELIBERATE rows with the owner's words excuse a divergence; pickup behavior is not deliberate.
- Secondary 40 and 50 ms: after the flinch time law has its pre-registered 20/25 ms test and the different-msec cell; subset 5 seeds x 5 levels per msec.
- Reported per cell in a table (seed, level, msec, rows, shots, hits, hit groups, resyncs, first divergence or none, classes covered). No percentages without the cell table.
- Quarantined cells (repeat failed, resync bad bar, harness mismatch, unseeded draw) are listed separately and do not count as passes.
- Wording rule: while streams stay inside the staging box (section 9, G) no result is called map-wide parity.

## 7. Work split
- Sims lane: generator and its tests (bars in section 2), manifest and hashes, the scenario table (start positions, give-list), resync tool and its ledger text line, diff-loop wiring. Light runs, one match at a time, nice'd.
- Path 2: run a stream file as an input (no rig change for the existing columns), repeat n = 2, commit outputs, RNG inventory of unseeded engine sources.
- Judge: review this spec before path 2 starts; rule on the ladder, S, L and N.

## 8. Open items
1. Reload and weapon-switch button and select codes: confirm what the rig harness executes [U].
2. Scenario start positions that make contact likely at each level (open-loop aim cannot track): chosen with the reference side's logged state when generating [J].
3. Falls and water are in scope for streams but their ledger rows stay OPEN until implemented or ruled deliberate.
4. Match length (2000 rows at 10 ms): with generator v2 client-pair equal-length pad (#955), the 2000-row figure is identical length for both clients in practice, not a cap; applies when path 2 uses the pair files [J].

## 9. v3 changes (judge, Dec 7 9:08-9:10 PM)
A. Angles: multiples of 2^-8 degree, exact shortest decimal ("37", "0.00390625"). Test (stream-gen.test.ts, bar 2): every angle parses to the same value in float32 and double, is a multiple of 2^-8, and round-trips through the formatter; fwd/side/up are integers. Pitch within +-89.
B. RESYNC (section 4) is a required tool with the injected state list given there.
C. RNG inventory is a prerequisite for any cell where flinch, spread or an unseeded draw can occur. The head-kick z uses a separate engine draw: logged by the reference side (DUZKICK pattern) and injected; in a differential cell the sim consumes the log, not its own draw. Toss path draws (weapons.cpp 689-690: RANDOM_FLOAT(100,150) up, (50,70) right) are on the list; unseeded draws in pickup and drop paths quarantine the cell. Path 2 owns the inventory.
D. Coverage bar, a priori: each match reports hits by hit group, shots by weapon state (single or burst) and flinch classes seen. A match counts toward parity only with at least 10 hits AND at least 3 hit groups; otherwise it is "quiet" and not counted.
E. Divergence classification, first: condition mismatch, confirmed defect, rig nondeterminism, or deliberate. No fitted offsets (bar 6).
F. Scenario rows added as their reference captures arrive: m4a1, awp, knife, usp; weapon-switch rows at T >= 0.5. Large flinch stays OPEN and is expected to diverge on m4a1 and awp.
G. One movement-physics scenario inside the box (stairs or ramps, jump, duck, strafe, crouch-walk). The safe box is a staging step, not a scope decision; path 2 confirms with a rig probe (surface and water level at corner points) that it has no water or edge.
H. v1 is open-loop and is the T = 0 baseline and pipeline test; v2 (reference-guided generation, frozen file) follows right after v1 passes bars 1-4. Msec 10 only in v1. Generator v1 so far: level 0 (scripted P1 duel, byte-identical to h10 and h40 files for seeds 0, 1, 12345) plus aim jitter and a movement overlay for levels 1-4; Generator v2 (#955, 7bd84b8): reaction delay and fire pattern channels built, client-pair equal-length pad. Weapon-switch and reload channels NOT built, codes [U] until path 2 confirms the two probes (reload bit 8192 passthrough; sel select mid-match and the deploy delay).

## 10. Pickup scenarios (owner, Dec 7 9:09 PM: "pickup m4s in some runs, awp in others, hours and hours of play")
Stage 1 = map-placed armoury entities; stage 2 = death drops with toss physics (a new quantity class). Judge ruling: pickup is by walking onto the item, no use button and no new stream column; the stream scripts the walk. A drop is a client command, not a usercmd button; an optional `cmd` column is added only after walk-over works.
Map facts (path 2's entity lump read of the arena map, 88 entities; I read the committed entity list src/maps/arena-entities-full.json and it agrees): 32 armoury_entity (count 1, no weapon_* spawns). Item 6 (M4A1) x20: z 0 at x -2048, y -432..-528 (3) and x -2049..-2052, y -576..-864 (8 in 48 steps); z 32 at x -1344, y -480..-912 (10, 48 steps). Item 10 (AWP) x12 on the z 224 plateau: x -992, -1056, -2528, -2464 at y 480/544/608. Start spawns x -2368..-2224, y -864..-416, z 0; deathmatch spawns x -1152..-1024, y -896..-512, z -4.
Source [R] (weapons.cpp): the armoury path is CArmoury::ArmouryTouch (2689-2825), not the weaponbox touch. The entity is SOLID_TRIGGER, box -16..16 x and y, 0..16 z (2516-2523, MOVETYPE_TOSS). A primary item is refused if the player already has a primary (m_bHasPrimary, 2716). Otherwise count--, GiveNamedItem(Ex) and GiveAmmo(table amount, ammo, max) (m4a1: 556Nato 60 max 90). The entity hides when its count reaches 0 (2824). No random draw in this path. The auto-switch on pickup is decided inside the add-item path (FShouldSwitchWeapon / CanHolster, line ~2287); Switch on pickup [R] (player.cpp 7260-7312, multiplay_gamerules.cpp 3272-3312): AddPlayerItem inserts the item, sets m_bHasPrimary for a primary, then switches only if FShouldSwitchWeapon: the weapon CanDeploy, no active item or auto-switch on (m_iAutoWepSwitch, default 1; value 2 also blocks while attack is held, REGAMEDLL_ADD), the active item CanHolster, and the new weapon's weight is greater than the active one's; then SwitchWeapon unless a shield is drawn. In the armoury path the clip is filled by GiveNamedItem and the reserve is added AFTER the switch decision (GiveAmmo follows). The weights and CanDeploy per weapon are [U] until read from the weapon info tables; the rig measures the result. armouryItemInfo (weapons.cpp 2656-2686): m4a1 gives 60 of 556Nato, awp gives 20 of 338Magnum, each capped by its max-carry constant; the earlier "90/30" is not assumed.
Restart (2545-2640 [R]): on a round restart the count is restored. REGAMEDLL_FIXES: count = initial count, origin restored from the cached spawn origin, dropped to the floor; without the fixes build, the first restart marks the entity counted and keeps count = initial, later restarts set count = int(initial / total guns * terrorists * 0.85), minimum 1. Hide sets EF_NODRAW (FIXES also makes it SOLID_NOT); Draw clears it. Round restarts do not occur inside a stream match in v1, so respawn timing is out of scope until a stream spans a restart [D]. Measured (docs/armoury-pickup-oracle.md): fresh player with knife+usp gets m4a1 in slot 1, clip 30, active weapon switches, 556Nato 60; a player holding a primary gets nothing for 80 ticks.
Scenario rows (all start in the staging box unless stated):
- m4a1-run: walk from the start spawn to an m4a1 at z 0 (about 180-320 units, 1 to 1.3 s at 250 u/s), then duel.
- awp-run: walk to an awp on the z 224 plateau. The route up is [U]; it must come from the map's walkable path (to be derived from the BSP, confirmed by a rig probe) before this scenario ships.
- mixed: both clients start with the pistol only; A walks onto an m4a1, B onto an awp; then A walks over an awp (guard row: no-op because A already has a primary, weapons.cpp 2716). v1 avoids same-frame touches of one entity (a race cell comes later).
Ownership, ammo carry and switch-on-pickup are source-defined: the rig measures, the scenario does not design them. Rig logs per pickup tick: slot, weapon id, clip, reserve, active weapon before and after, nextprimary, box state. Coverage classes added: pickup, drop, auto-switch, ammo carry, weaponbox existence and removal, toss physics (stage 2).

## 11. Corpus estimate (planning, INFERRED from the rig script and path 2's report; not measured by me)
Rig is real-time and one server at a time on the 2 shared cores, so wall time is additive. Fixed cost per run about 25 s (18 s boot plus about 7 s settle, path 2 and run-duel.sh: sleep 18, two bot adds, 700 + 30 settle frames); match game time T_m; wall per run = 25 s + T_m (+ a few seconds to quit).
| plan | matches | game time each | wall per run | single pass | with repeat n = 2 |
|---|---|---|---|---|---|
| start: 8 seeds x 5 levels, 20 s | 40 | 20 s | 45 s | 0.5 h | 1.0 h |
| same at 2 seeds more (S = 20) | 100 | 20 s | 45 s | 1.25 h | 2.5 h |
| long matches, 120 s | 100 | 120 s | 145 s | 4.0 h | 8.1 h |
| "hours of play": 10 h game time in 120 s matches | 300 | 120 s | 145 s | 12.1 h | 24.2 h |
Overhead share: 56% at 20 s, 17% at 120 s. Game time per wall hour: 0.44 h at 20 s, 0.83 h at 120 s (single pass), half that with n = 2. The sim side is cheap (a 2600-row cell replays in well under a second in the existing tests), so the rig sets the pace. To reach hours of game time, matches must be long (about 120 s or more) and the n = 2 repeat must be a policy choice for the judge: every cell (doubles the cost) or one cell per (scenario, level) class plus any cell that diverges [D, judge]. Stage 1 policy [J, 12-08]: n = 2 on EVERY Stage 1 cell, all 40 - they are the first captures and the references for everything after; a non-repeating cell misread as a sim divergence would waste more time than the extra 0.5 h rig wall. A cell whose repeat differs is quarantined, goes to path 2's RNG inventory, and is not compared. For later S = 20 and the 1000-match scale-up the policy relaxes to n = 2 on one cell per (scenario, level) class, on every divergent cell, and on every cell after a rig rebuild; the judge rules again then. No parallel rig runs. Pickups add walking time only. The 110 s timeout in run-duel.sh must rise for matches above about 85 s [U, path 2].

## 12. Scale plan: 1000 matches, several clients per match (v4 draft)

All wall figures are INFERRED from 25 s fixed rig overhead per run plus game time, one run at a time. None is measured at scale.

Stages (each stage must be clean before the next starts):
| Stage | Matches | Game time | Wall per run | Total wall |
| 1 | 40 (5 levels x 8 seeds, glock/usp, 10 ms) | 20 s | 45 s | 0.5 h |
| 2 | 200 (adds m4a1/awp pickup scenarios, reload/switch channels) | 60 s | 85 s | 4.7 h |
| 3 | 1000 (full grid, plus water/falls later, outside the safe box) | 60 s | 85 s | 23.6 h |
| 3 alt | 1000 at 120 s | 120 s | 145 s | 40.3 h |
With n=2 on divergent cells only, add about the divergent fraction. Boot sharing (several cells per boot) would cut the 25 s term; path 2 to report.

Grid: scenario (duel glock, pickup m4a1, pickup awp, mixed) x T level (0, .25, .5, .75, 1) x seed. 1000 matches is about 4 scenarios x 5 levels x 50 seeds.

Clients per match: N = 2 is the base. More clients keep wall time near flat and multiply per-player data and interactions (N clients give N streams and N(N-1) shooter/target pairs). Needs from path 2: does the rig harness support more than 2 clients per match, and what changes. Open for the judge: bars per client or per match, ordering of same-frame events, 10-hit/3-group rule scope. Until ruled, the rule is kept per client, reported per cell.

Each client is one stream file; the manifest has one row per client with stream hash, seed, level, msec, weapon, scenario.

### 12.1 Rulings folded in (relayed 9:16 PM)
- Evals are scripted client streams only. No bot AI, no bot cvars, no bot-driven clients in any capture or replay.
- Staged N per match: 2, then 3, 4, 6, up to 12. Coverage is reported per client and per match.
- Divergences carry root-candidate "caused-by" links, and the condition check includes an entity-order index.
- Race scenarios are kept separate. New multi-client classes are tagged.
- Stage gates: 40, then 200, then 1000. The next stage does not open until the top divergence classes each have a row in progress or deliberate.
- Stage 3 is generated at the N the gates allow, not redone.

### 12.2 m4a1 kick draws (path 2 finding, relayed 9:54 PM, pending judge ruling)
The m4a1 lateral kick flip uses an unpinned random draw on the reference side (weapons.cpp 765 and 806), so m4a1 auto-fire cells made before the pinned-draw build do not repeat at n=2. Path 2's fix logs the draws (DUZKB lines). Cells on the old build are not valid references. The sim must consume the logged draws in differential cells, as it does for the existing kick draws. m4a1 stream cells wait for the new build.

### 12.3 Seed width and rig draws (judge ruling, relayed Dec 7 10:24 PM)
- The per-command spread seed goes through seed_table[seed & 0xFF]: only 0..255 are distinct. The generator writes a per-command seed in 0..255 on levels 1 to 4 (its own sub-stream, added after aim and move, so those streams are unchanged). Level 0 keeps the scripted file's stream seed so it stays byte-identical to the committed input.
- The sim port masks the same way (test/spread-seed-mask.test.ts: seeds differing only above the low byte give identical spread). The rig side is for path 2 to confirm.
- Distinct spread patterns per weapon are at most 256 per shot slot. Match variety comes from aim, timing and movement, not from the seed.
- Stream files stay HEADERLESS (judge ruling, relayed Dec 7 10:28 PM): no format change. The cell seed lives in the manifest row and the cell directory name, not in the stream file. The rig latches the cell seed once per run (env DUZ_CELLSEED, else the first ent-1 row) and derives its pinned draws from it with a rig-local splitmix64 (replacing the fixed 3,5,6,1 sequence).
- The rig's splitmix recipe is NEVER ported into the sim. Differential cells consume the rig's logged draws (by index and call site, per the Dec 7 9:54 PM ruling); real play uses the sim's own PRNG under distributional bars only. Anyone tempted to make the sim reproduce the rig's draws directly should re-read this line.
- Draw-coverage bar: per match set, report the distinct draw values seen per range (per direction_change range for KickBack). It sits next to the real-play bar (sim PRNG, uniform over the full range, chi2 on at least 500 draws per range), which stands.
