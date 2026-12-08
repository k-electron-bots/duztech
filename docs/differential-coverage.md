# Differential coverage: scripted inputs into the reference game and the duztech sim

Single writer: the ledger lane. Rows are checked against the committed tests and fixtures on main, not against relays. A row that is not shown exact or within a bar by a committed artifact is NOT COVERED or PARTIAL. The judge rules on each row when its fixture lands.

## Track (owner, Dec 7 5:49 PM and 5:50 PM, relayed by Main)

"Play sim vs sim on 1.6 and same logic sim vs sim on duztech. The resulting matches should be identical." and "Not bots. Sims." This is engine-level: identical scripted input must give identical results tick for tick. It is not bot AI.

## Method (judge ruling, relayed by Main, 2026-12-07)

- Fixed spawn and start state.
- Scripted input CSV with fixed msec (10, 40 or 50).
- Weapon pinned: no pickups, mp_buytime 0, the #772 pinned conditions.

## Bars (judge, relayed by Main; the a-priori rules, never fitted to data)

- EXACT for integer or deterministic quantities: ammo, clip, nextattack ticks, health, armor, flags, weapon state.
- 0.5 u for positions and 0.5 u/s for velocities.
- 0.01 deg for view and punch.
- RNG quantities are exact only if the rig can fix the seed. Otherwise a labelled envelope.

## Status words

- EXACT: integer or deterministic quantities identical on every compared row, shown by a committed test or artifact.
- TOL: numeric quantities inside the bars above, shown by a committed test with its asserted bounds.
- PARTIAL: some quantities or conditions are shown, and the row says which are not.
- NOT COVERED: no committed comparison against the bars, or the committed comparison shows a mismatch.

Statuses come from reading the tests and docs on main (2026-12-07). I did not rerun the suites for this file. "Asserted bound" means the number in the test source.

## Exempt

Grenades, bomb, hostage, VIP, shield and buy are exempt (judge, relayed).

## Rows

| mechanic | fixture | bar | status | PR |
|---|---|---|---|---|
| Ground accel from rest, 10 ms | oracle/accel.in.csv and accel.out.csv, oracle-differential.test.ts | 0.5 u, 0.5 u/s | TOL: asserted max velocity error under 1e-3 u/s, position under 1e-2 u (float32 against doubles, so not bit exact); first 299 frames, then a wall | rig recipe #237 (per fixtures README) |
| Friction decel, then accelerate, 10 ms | oracle/decel.in.csv and decel.out.csv | 0.5 u, 0.5 u/s | TOL: 290 frames, asserted velocity under 1e-3, position under 5e-3 | #237 |
| Duckwalk, then unduck while walking, 10 ms | oracle/duckwalk.in.csv and duckwalk.out.csv | 0.5 u, 0.5 u/s, flags exact | TOL: 200 frames, velocity under 1e-3, position under 5e-3; duck flag mismatches asserted 0 (flag exact) | #237 |
| Jump, land, duck, unduck, jumpduck, 10 ms | oracle/jumpduck.in.csv and jumpduck.out.csv | 0.5 u, 0.5 u/s, flags exact | TOL: velocity under 1e-3, z under 5e-3; duck flag mismatches asserted 0 | #237 |
| Airstrafe (jump, strafe, yaw turn), 10 ms | oracle/airstrafe.in.csv and airstrafe.out.csv | 0.5 u, 0.5 u/s | PARTIAL: TOL on rows 0 to 99 only (velocity under 1e-3); the rig lands on a 32 u ledge at row 100 that the arena lacks, so later rows are not compared | #237 |
| Freeze period (maxspeed 0 or 1: forward blocked, jump and duck work), 10 ms | oracle/freeze.in.csv and freeze.out.csv | 0.5 u/s | PARTIAL: velocity assert is under 1 u/s (row 0 keeps 0.7 u/s, ledger row 1.45), which is looser than the 0.5 u/s bar; z under 5e-3, duck flag exact. My addition, not on the judge list | not recorded |
| Spawn free fall, plateau and pit, 10 ms | oracle/mapdrop.in.csv, mapdrop-plateau.out.csv, mapdrop-pit.out.csv, mapdrop-oracle.test.ts | 0.5 u, 0.5 u/s | TOL: frame by frame, asserted xy 1e-2, z 5e-3, velocity 1e-3. My addition, not on the judge list | not recorded |
| Step-up (four 16 u steps, stop at the 28 u face), 10 ms | oracle/stepup.in.csv and stepup.out.csv, wallstep-oracle.test.ts | 0.5 u, 0.5 u/s | TOL: asserted xy 1e-2, z 5e-3, velocity 1e-3 on the committed file | not recorded |
| Wall slide (diagonal impact, clip, staircase, corner), 10 ms | oracle/wallslide.in.csv and wallslide.out.csv | 0.5 u, 0.5 u/s | PARTIAL: TOL on the committed file. The pinned recapture shows an open remainder of 14.3 u and 17.3 u/s at the weapon switch (ledger row 1.278 item 3, OPEN, [U], relayed, not reread by me) | #772 recapture |
| Movement at 40 and 50 ms (accel, decel, duckwalk, jumpduck, airstrafe, stepup, wallslide) | oracle/cadence/*-40 and *-50 (.in.csv, .out.csv), pinned recapture, decel 49, 51 and 60 as extras | 0.5 u, 0.5 u/s | PARTIAL: stepPlayer at dt = msec is reported exact against the rig rows (0.001 u and 0.001 u/s, five scenarios plus step-up and wall-slide, ledger row 1.280, relayed from the picker lane, not rerun by me). The production Game path still steps 10 ms until #774 merges, so the Game-level result is not EXACT. Above 50 ms the engine step rule is [U] and not a gate (row 1.278). Exact at 40 and 50 ms once #774 merges, per the judge | #772 (4c600b0); #774 open, no hash |
| Movement at 4, 7, 11, 16 and 33 ms | oracle/cadence/*-4, -7, -11, -16, -33, cadence-oracle.test.ts | 0.5 u, 0.5 u/s | PARTIAL: the replica steps 10 ms, so 16 end-of-run exceedances are pinned as accepted divergences (largest: airstrafe at 33 ms, 12.24 u and 11.08 u/s). The control at 10 ms matches. The a-priori test bound is 1 u and 2.5 u/s | not recorded |
| Knife stab and slash, line path and damage | oracle/melee, oracle/melee-stab-linepath (capture PR #365, row 1.166), melee-oracle-fixtures.test.ts, melee-stab-linepath.test.ts | damage exact, fractions per the judge | PARTIAL: damage is read from the capture and compared exactly (18 backstab cells, boundary pins at yaw 36.8 and 36.9 and cone 22.9 and 23). 8 line-path cells are PARKED (it.fails); three named ones are off by 0.008 to 0.027 in frac. Row 1.166 KNIFE_LINE_PATH pins are still open | #365 |
| Hit-group sweep, boundary positions | oracle/hitgroup-sweep (181 fine cells), docs/oracle-hitgroup-boundary.md | judge a-priori rule: 90% of transitions within 2 u | PARTIAL: PASS-NARROW, 26 of 26 transitions within 2 u (max interior 0.57 u). The 2 u rule is looser than the 0.5 u bar. The harness is stored as .txt and is not run in CI. The head, chest and stomach floor of 10 kept cells is not reached | #758, #759, #760 |
| Water climb-out and water-jump-out at the bank | oracle/water-climbout (docs/oracle-water-climbout.md); bankexit.test.ts | 0.5 u, 0.5 u/s, waterlevel exact | PARTIAL: bankexit.test.ts compares 12 hand-copied spot ticks from an issue comment at 0.05 u, waterlevel exact. The committed water-bank CSV fixtures are not replayed by any test I found | not recorded |
| Held jump in water | oracle/water-jump-held (docs/oracle-water-jump-held.md) | 0.5 u/s | NOT COVERED, DEFECT (judge ruling 2026-12-07, relayed by Main): OPEN movement mismatch against #704. Rig vz 96.00 every row with jump held; swim.test.ts pins a decaying vz (96.0, 92.16, 88.47 and so on), inferred from the pins, I did not run the sim. Source: PM_Jump in water sets upward velocity each frame while held (pm_shared.cpp, waterlevel 2 or more branch; the owning lane must re-read the line, I did not). The swim.test.ts pin encodes sim behavior and must be replaced, not kept: failing-first against the #704 rows at 0.5 u/s, mutant is the old decay. Lane: picker lane, queued after PR C and the discrete-command PR. Physics, so the owner's Dec 7 3:53 AM water waiver does not cover it. Ledger row 1.293 | #704 (fixture) |
| Walk-off at the plateau lips | oracle/plateau-lip, lip-walkoff-oracle.test.ts | 0.5 u, leave row exact | TOL: leaves on the rig's row (asserted equal), health 100, z under 0.01 and x, y under 0.02 at the rows +0, +100, +280, +400 only (spot rows, not every row) | not recorded |
| Kills, falls and drowning | docs/oracle-kills-falls-drowning.md, oracle/round-length, drowning-oracle-timing.test.ts, fall-damage.test.ts | health exact | PARTIAL: drowning gap is exactly 101 ticks in the sim against 1.00 or 1.01 s in the oracle (1384 gaps), first hit tick 1201. Fall damage: the formula test uses worked values and the rig profile of issue #21 (the lip test comment says within 0.05 hp for 100 to 700 u; I did not read that table), so health is not shown exact. Judge ruling 2026-12-07 (relayed): fall damage is NOT COVERED as a differential; formula test plus the issue #21 profile is PARTIAL [R] evidence. The profile is 6 hard-coded (height, hp) pairs in fall-damage.test.ts, not committed capture files; capture files usp-fall-256 and usp-fall-512 exist but no test replays them. If the profile comes from rig captures, show the files and the judge reclassifies to TOL | not recorded |
| Wide hook (natural capture) | oracle/wide-hook | not applicable | NOT COVERED (accepted by the judge 2026-12-07): a natural 12-bot run under the old rig artifact (docs/oracle-wide-hook.md, ARTIFACT-DERIVED, SUPERSEDED-PENDING-RERUN), no scripted input, so it is not a differential | not recorded |
| Live pose classes (bone origins) | oracle/live-pose-onehanded, oracle/live-pose-classes, docs/hitbox-live-pose.md | 0.5 u | PARTIAL: onehanded at blend0 113 reproduces within 0.029 u rms (max 0.067 u) by tools/mdl/live_pose.py (a script, not a CI test). The sim table is truth only at blend0 113; other pose classes are expected wrong. Ducked pose is [R] (ledger row 1.94) | not recorded |
| USP silencer toggle | oracle/usp-silencer (usp-sil2) | nextattack exact | PARTIAL: the fixture shows nextattack 3.12 at row 300 (set value 3.13 s, build flags checked in the doc). The sim constant is 3.13 s (game.test.ts, weapon-timing-source.test.ts). No test replays the fixture, so ticks are not compared | #514 (rig fixture, per row 1.18) |
| Weapon drop and pickup | oracle/weapon-drop (drop-near trace, manual drop) | integer state exact, 0.5 u | NOT COVERED: the fixture is a manual DropPlayerItem (box at +10 x, 400 u/s, lands on row 30, pickup next frame). The sim tests (weapon-drop.test.ts) build their own cases for death drops and do not replay the trace | not recorded |
| Armoury pickup | oracle/armoury-pickup (arm-fresh, arm-held), armoury-oracle.test.ts | integer state exact | EXACT: fresh case clip 30, reserve 60, slot 1, weapon m4a1, active switched; held-primary case unchanged with the item left. Two cases only; ammo-at-max in the held case is weak evidence, the weapon list is the proof (doc note 2) | not recorded |
| Round restart delay and death-to-respawn dwell | oracle/round-timing, oracle/roundflow-natural, roundflow-oracle.test.ts | tick exact | PARTIAL: oracle dwell 5.0167 s against the sim within 0.03 s (asserted); rig restart is 5.000 s plus up to one frame. Movement, accuracy and punch asserted at xy 1e-2, acc 1e-3, punch 0.05 in the same test, looser than the 0.01 deg bar | not recorded |
| Round length (natural 12-bot) | oracle/round-length | not applicable | NOT COVERED: bot driven, ARTIFACT-DERIVED (docs/oracle-round-length.md), not a scripted-input comparison | not recorded |
| Item-kill delay | oracle/item-kill-delay | exact | PARTIAL: the rig box lives 300.0070 s (300 s plus one 10 ms frame, mp_item_staytime). The sim constant is 300 s and weapon-drop.test.ts asserts expiry at 300 s. No test reads the fixture | not recorded |
| Trace A/B (DUZ_TRACE on and off) | oracle/trace-ab, docs/oracle-trace-clobber-audit.md | not applicable | NOT COVERED as a sim differential: this is a rig-side control for the replay hook. It has no sim side | not recorded |

## Not covered (judge list), with queue

| mechanic | fixture | bar | status | PR |
|---|---|---|---|---|
| P1 fire cycle, accuracy and punch: m4a1, usp, glock18, knife, awp | glock18 duel capture, seeds 0, 1 and 12345, on main in #798 (1229a60, oracle/duel/p1-glock, rig harness README and patch, manifest); results are in the first-divergence log. #801 (5281dd8, on main, oracle/duel/p1-glock-v2): glock18 v2 fixtures, 10 ms primary cells for seeds 0, 1 and 12345 (n=2), 40 and 50 ms secondary cells, manifest.json and rig-duel.patch.txt (relayed summary; I checked the commit is on main and read its file list, not the captures). Earlier glock-*, usp-ladder-*, usp-hg-*, weapons-awp-* were never scored against these bars. The judge accepted #801 as repeat-exact; the seed 1 40 ms victim punchx quarantine is explained by ledger row 1.306 | clip, ammo, nextattack ticks exact; punch 0.01 deg; RNG exact only with a fixed seed. Path 2 will add DUZ_SEED; the spread-vector check needs at least 3 seeds per weapon (seed 0 plus two others), and glock needs release rows (judge, relayed 2026-12-07) | NOT COVERED | none |
| Spread and recoil per weapon | as P1 | as P1 | NOT COVERED | none |
| P2 damage with armor and ranges | usp-ladder-*, usp-hg-* exist, not scored | health and armor exact | NOT COVERED | none |
| P3 fall damage across heights | usp-fall-256 and usp-fall-512 exist, see the kills row above | rig drops 100 to 600 u, flat and slope, 40 and 50 ms; health EXACT, landing velocity 0.5 u/s (judge, relayed 2026-12-07) | NOT COVERED (judge list) | none |
| P4 weapon deploy, reload and switch tick timing | glock-reload-* and weapons-awp-reload exist, not scored | nextattack and weapon state exact | NOT COVERED | none |
| P5 player-vs-player collision and standing on a head, and the two-client different-msec punch decay fixture (shooter 40 and victim 10, and the reverse; ledger row 1.301) | none | 0.5 u | NOT COVERED | none |
| P6 round flow, respawn and score | see the round rows | exact | NOT COVERED | none |
| P7 scope and zoom | weapons-awp-zoom* exist, not scored | exact | NOT COVERED | none |
| P8 doors and movers | none | 0.5 u | NOT COVERED: path 2 lists the BSP entities first. The committed entity list (src/maps/arena-entities-full.json, 88 entries) holds only worldspawn, light_environment, infodecal, armoury_entity, info_player_start and info_player_deathmatch, no mover class. I did not read the BSP entity lump itself | none |
| Ladders | none | not applicable | N/A pending the BSP lump check: no ladder class appears in the same entity list | none |

## Queue (judge, relayed)

P1 fire cycle, accuracy and punch for m4a1, usp, glock18, knife, awp. P2 damage and armor. P3 fall damage. P4 reload, deploy and switch ticks. P5 player-vs-player movement. P6 round flow. P7 scope and zoom. P8 doors and movers.

Roadmap item (owner request, Dec 7 9:07 PM, relayed by Main; not started, nothing built or measured): seeded temperature variation in the sims. A seed plus a temperature generates one scripted command stream, replayed identically on the reference game rig and on duztech, so each seed is a new match to diff until parity is 100 percent. Division of work as relayed: the spec is by the sims lane, rulings are by the judge, and the rig stream consumer is by path 2. Timing: after the glock PRs. The bars, status words and first-divergence filing process above apply unchanged to each seed. Open: the stream format beyond the ladder is per the spec above, which I have not read.
Spec update (judge and sims lane, relayed by Main Dec 7 9:10 PM): the spec is docs/temperature-streams-spec.md on the WIP branch sim/glock-fire-path (not on main, not read by me). Ladder T in {0, 0.25, 0.5, 0.75, 1}, 8 seeds per level, 10 ms. Parity counts only matches with at least 10 hits and at least 3 hit groups. Coverage classes added by the judge, all NOT COVERED until a fixture lands: pickup (touch), drop, auto-switch on pickup, ammo carry, weaponbox existence and removal, and weaponbox toss physics (stage 2). Tracked here; each class gets a row in the Rows table when its first fixture lands.

Owner direction, Dec 7 9:13 PM (quote relayed by Main): "Pause all bot related work until we have hours of evals. Yeah but keep running 1.6 generations while duztech replications come at a slower rate behind. So you can have literal hours of eval data that'll generate roadmap for months." Consequences as relayed:

1. All bot-related work is paused (bots lane, hunt-area, #666 hunt and bot PRs, retreat-on-footprint, bot landings in the held queue) until hours of evals exist. No new bot work and no bot merges. Non-bot parity PRs in flight (#774, #780, #788, glock A/B, duck) continue. Owner steer, Dec 7 9:15 PM (quote relayed by Main): "Also no bots in our sim evals". Evals are scripted client streams only: no bot AI, no bot_ cvars and no bot-driven clients in any capture or replay.

Multi-sim ruling (judge, Dec 7 9:15:52 PM, summary relayed by Main; exact text not relayed): staged N (2, then 3, 4, 6, up to 12); per-client plus per-match coverage; root-candidate caused-by links; an entity-order index in the condition check; race scenarios kept separate; new multi-client classes tagged; stage gates 40, then 200, then 1000 matches, and the next stage does not open until the top divergence classes each have a row in progress or a deliberate row. Stage 3's 1000 matches are generated at the N the gates allow, not redone. The sims lane folds this into spec v4; path 2 adds rig N-client support per the judge's item 6. Nothing is captured or measured yet.

UPDATE 9:15 PM (relayed by Main): Karim answered "Merge" on #780 and #788, so those two are un-held; CI runs in the order #774, #780, #788, then the duck and glock PRs, and the judge merges each on the exact-head CI table. The 3.0 s aim-hold, loadout PR, brake A/B, bot S-slot, hunt-area and #666 stay paused. Earlier text: Pause scope as relayed at 9:14 PM: #780, #788, the 3.0 s aim-hold, the loadout PR, the brake A/B and the bot S-slot HOLD (no merge, no new work), pending Karim's answer to a question Main asked with a hold recommendation. After #774, CI for #780 and #788 is not to be run until Main says; the duck PR and the glock PRs run next. Ledger bot rows keep their current status; I add nothing to them from the paused lanes.
2. Capture is decoupled from replication. The rig runs generations continuously, back to back, queued, light on the shared cores, producing frozen stream files plus logged reference captures. duztech replays and diffs lag behind at their own rate. The captured corpus is the product: each cell has a stream hash, the rig log, an md5, and n=2 where the judge requires it.
3. Path 2 runs the generator cells as a standing queue after the current ledge and flinch captures: first the T 0 to 1 ladder, 8 seeds, 10 ms, glock and usp; m4a1 and awp pickup scenarios are added as the sims lane finishes them. Path 2 reports the boot-sharing result and the rig-wall timing. The sims lane finishes generator channels and pickup scenarios first, with replay and diff behind at lower priority.
4. Judge rulings (DECIDED, see the update below): the n=2 policy for a long continuous queue (every cell, or one per scenario and level plus divergent cells) and the corpus manifest format so lagging replication can be audited. UPDATE (relayed by Main Dec 7 9:14 PM): Main says the n=2 policy, the manifest schema, the queue order and the roll-up were accepted as ruled (the storage line below was superseded by the second off-box copy in the RULED text); RULED by the judge (summary relayed by Main Dec 7 9:14 PM; exact text not yet relayed, requested). n=2 policy: n=2 is required for the first cell per scenario, T level and rig build at seed 0, for every sim-divergent cell before it becomes a row, and for any new-path cell; a 1-in-10 hash-chosen audit; the rest are n=1 and labelled. Manifest: one append-only JSONL manifest, one row per cell plus update rows per replication. Raw logs are kept local plus a second off-box copy; the repo gets the manifest, streams and divergent-cell fixtures. Queue order and roll-up: accepted per Main, details not relayed. Storage decision, relayed: raw logs stay on the rig box local disk, compressed, with sha256 in the manifest; the repo gets only the manifest, streams and divergent-cell fixtures; path 2 reports free disk and projected GB per 100 cells, and Main moves to a hosted artifact store only if disk runs short.
5. This doc tracks, per cell, captured against replicated against diverged. No cell is tracked yet; the table is added when the first manifest lands.
6. Rig build ruling (judge, relayed by Main 2026-12-08 1:09 AM): cs.so eda30cec is approved as the one build going forward; crouch dumps must not set DUZ_VCSHOT; md5sums and the README record it (the artifact update itself belongs to the fixture lane, not the ledger).
7. Manifest ruling (judge, relayed by Main 2026-12-08 1:24 AM): do not manifest the new dirs; the per-dir README plus md5sums is the record.
8. Standing inspection step (judge, relayed by Main 2026-12-08 1:27 AM): for any PR that modifies a pre-existing file, diff it against current main and account for every dropped line before acceptance.

## First-divergence log (companion to the rows above)

Filled from reports by the sims lane (first-divergence compare tool and sim duel harness), relayed by Main (2026-12-07 6:16 PM). The ledger lane records them here and stays the single writer. Each confirmed divergence also gets its own row in docs/fidelity-coverage.md.

Rules:
- One line per scenario and run. The first divergence is the first row where any compared quantity leaves its bar, stated as row and game time.
- The suspected rule is INFERRED until a test shows it. A confirmed rule names the source line and the test.
- The end-state diff is taken at the last row of the scenario and lists every quantity outside its bar.
- A measured delta cites a committed artifact. A delta with no committed source is labeled "relayed by Main, not VERIFIED".

Filing process (judge, relayed by Main 2026-12-07 6:16 PM):
- Each divergence report line becomes a ledger row from the tool's text output, filed by the ledger lane. The sims lane does not hand-write rows.
- Row title: "Differential: scenario first diverges at row N (t=...): quantity, rig X vs sim Y". Status OPEN, MEASURED, with fixture paths and the report commit. Owner is the lane that owns the mechanic. The suspected rule is INFERRED with its source path.
- One row per first divergence per quantity class. No cascade duplicates.
- Judge triage: (a) condition mismatch: fix the capture, no row. (b) confirmed defect: OPEN with a failing-first test at the bar, a source-port fix and a mutant. (c) rig nondeterminism: measure the repeat spread, adjust the a-priori bar with disclosure. (d) deliberate (an owner exemption by name): DELIBERATE row with the quote and its scope.
- Fix queue by player-visible impact (movement, health, damage, fire first), then earliest divergence first within a scenario.
- Porting PRs on the same mechanic cite the fixture and show the before and after first-divergence report.
- Owner-facing table: scenarios with no divergence, scenarios that diverge with row, quantity and rule, and counts by status.

| scenario | fixture | first divergence (row, time) | quantity | delta | suspected rule (INFERRED until test) | status | end-state diff at last row | ledger row |
|---|---|---|---|---|---|---|---|---|
| duckwalk-40 | oracle/cadence/duckwalk-40 | row 15, time not relayed | oz and FL_DUCKING | rig finishes the duck one row later | INFERRED, duck timer stepping, source path not relayed | OPEN (b), picker lane | not relayed | 1.294 |
| duckwalk-50 | oracle/cadence/duckwalk-50 | row 12, time not relayed | oz and FL_DUCKING | one row, rig later | as above | OPEN (b) | not relayed | 1.294 |
| jumpduck-40 | oracle/cadence/jumpduck-40 | row 70, time not relayed | oz and FL_DUCKING | one row, rig later | as above | OPEN (b) | not relayed | 1.294 |
| jumpduck-50 | oracle/cadence/jumpduck-50 | row 56, time not relayed | oz and FL_DUCKING | one row, rig later | as above | OPEN (b) | not relayed | 1.294 |
| p1-glock crouch hold | oracle/duel/p1-glock (#798, 1229a60, on main) | row 311, time not relayed | oz and FL_DUCKING | one row, rig later | as above | OPEN (b) | not relayed | 1.294 |
| p1 damage | oracle/duel/p1-glock (#798, 1229a60, on main) | row 140 | ent2 health | off by 1 hp | INFERRED, float versus rounded health | OPEN (c), sims lane, high | not relayed | 1.295 |
| p1 accuracy after clip empties | oracle/duel/p1-glock (#798, 1229a60, on main) | row 186 | accuracy | rig 0.6, sim 0.9 | INFERRED | OPEN (c), sims lane | not relayed | 1.296 |
| p1 nextsecondary | oracle/duel/p1-glock (#798, 1229a60, on main) | row not relayed | nextsecondary after a shot | rig 0.11, sim 0 | INFERRED | OPEN (c), sims lane | not relayed | 1.297 |
| p1 shots counter, held semi-auto | oracle/duel/p1-glock (#798, 1229a60, on main) | row not relayed | shots counter | rig 2, sim 1 | INFERRED | OPEN (c), sims lane, low | not relayed | 1.298 |
| p1 burst follow-ups | oracle/duel/p1-glock (#798, 1229a60, on main) | row not relayed | follow-up shots per frame | rig 269, 270, 271; sim 269 three times | INFERRED | OPEN, condition-pending | not relayed | 1.299 |
| p1 reload | oracle/duel/p1-glock (#798, 1229a60, on main) | clip 0 at row 241 | clip, reserve, nextattack | rig clip 0, reserve 90, nextattack 2.16; sim clip 20, reserve 70, nextattack 0 | INFERRED | OPEN, condition-pending | not relayed | 1.300 |
| p1 burst follow-up hit group, seed 12345 | oracle/duel (fixtures on main) | rows 1077 and 1078 | hit group on an identical ray (compare origin and hit position too) | rig arm (4), sim stomach (3) | INFERRED: victim pose or hitbox between shots; the earlier arm-kick defect candidate is RETRACTED | OPEN, condition-pending, sims lane | not relayed | 1.309 |
| p1 hit-distance basis, seed 0 | oracle/duel (fixtures on main) | row 560 | chest damage | rig 17, sim 18 | MEASURED (relayed, path 2 DUZHITF): falloff uses the traveled distance to the hit point, 571.54 gives 17.99 so 17; the sim uses origin to origin | OPEN, defect candidate, sims lane | not relayed | 1.312 |
| p1 hit group, seed 1 | oracle/duel (fixtures on main, #818 46ac332) | row 1492 | hit group on the same ray | sim head (1) damage 72, rig arm (4) damage 18 | 0.026 u box-edge sliver in seq 19 (relayed); a-priori bar transitions within 0.02 u; sim epsilon 0.8 is a [U] guard | hull rule CLOSED against rig origins (superseded Dec 7 11:10 PM: the expansion shape is OPEN, see row 1.309) (WIP 7b74e1e, not merged; sv_clienttrace 1 MEASURED in #821); judge PARTIAL: bone chain residual 0.008 to 0.05 u is row 1.314; WIP (7b74e1e, relayed 8:38 PM): bone chain cause found (yaw blend), 0.01 u bar met, row 1492 edges within 0.02 u, pain pose ported for gut_flinch, seeds 0, 1 and 12345 at 10 ms show no divergence; WIP 4beeae7 (relayed 8:41 PM): end-point bar met on all 162 committed rig hits except the h40 t=212.44 burst start (one 40 ms row late, secondary, OPEN); row stays OPEN until the PR merges | not relayed | 1.309 |
| p1 glock18 f10 seed 0, shooter and target | oracle/duel (fixtures on main); results from WIP sim/glock-fire-path aa9ed07, 5b43eda, 25edbba, not on main | none | all compared columns | no divergence over shooter 2684 rows and target 2984 rows (relayed, 10 ms cells) | not applicable | no divergence on the WIP branch, not merged | none | none |
| p1 glock18 f10 seeds 1 and 12345 | as above | s1 row 1492, s12345 rows 1077 and 1078 | hit group only (plus the punch and health that follow) | see row 1.309 | s12345 rows 1077 and 1078: the sim lacks the seq 99 pain pose (CONFIRMED by the judge, relayed); s1 row 1492: see the next line | OPEN, sims lane | not relayed | 1.309 |
| p1 stale pins from the old fit | WIP branch sim/glock-fire-path ee4ba0e, not on main | not applicable | sim pin values | 145 u round 1 22 to 23; follow-ups 17 to 24 (145 u), 17 to 23 (260 u), 16 to 23 (333 u); chain [17, 11] to [24, 17] | stale basis, condition unrecorded | OPEN, pending-merge | not applicable | 1.313 |
| p1 burst follow-up damage, seed 12345 | oracle/duel (fixtures on main) | rows 1077 and 1078 | damage | rig 22, sim fixed 18 (gun.ts:572, [U] shortcut; port the source formula, never tune to 22) | INFERRED | OPEN, condition-pending, sims lane | not relayed | 1.311 |
| p1 arm hit damage | oracle/duel (fixtures on main) | rows not relayed | damage on three consecutive arm hits at distance 570 | 18, 22, 22 | unexplained, SOLVED (relayed): burst range modifier 0.90 with its own distance gives 22, semi-auto 0.75 gives 18; class (b), row 1.311 | OPEN, unexplained | not relayed | 1.310, 1.311 |
| p1 victim punchx | oracle/duel/p1-glock (#798, 1229a60, on main) | from row 133 | victim punchx | not relayed | cause found by path 2: unseeded rig RNG in the head kick z draw, see row 1.306; rig now seeded | QUARANTINED (judge), sim port row 1.306 | not relayed | none |
| p1 seed 12345 | oracle/duel/p1-glock (#798, 1229a60, on main) | row 269 | not relayed | not relayed | rig-side | QUARANTINED (judge), no row | not relayed | none |
| p1 passing pins | oracle/duel/p1-glock (#798, 1229a60, on main) | none | first shot and every tap shot row, spread draws, directions, semi-auto clip, hitgroup per hit | spread draws 2e-7, directions 1e-4, others exact | not applicable | no divergence | none | none |

Conditions (relayed by Main 2026-12-07 7:25 PM): duck timing (1.294) NATIVE. Weapon rows 1.295 to 1.298 were seen at 40 ms, so SECONDARY until reproduced at msec 10. Rows 1.299 and 1.300 stay condition-pending. Times and values are filled from the tool's text lines when the sims lane PR lands.

Condition ruling (judge, relayed): the weapon primary cell is msec 10; msec 40 and 50 are secondary for weapons. Source of every line above: the compare tool report at WIP branch sim/differential-tool abd0557 and 2b6120f, not on main; the duel fixtures are on main in #798. Relayed, not VERIFIED by me.
