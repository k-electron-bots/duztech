# ADR 0004: Fidelity ledger

Karim's requirement (Dec 2 2026): "Every map and game play detail must be identical." reference game and the decompiled arena are the spec of record. Any gap is listed here. Nothing is approximated silently.

Status key: VERIFIED (sourced), UNVERIFIED (recalled from reference implementation, not checked against a source this session), DEVIATION (known difference).

## Map
- VERIFIED: geometry (162 solid cells, 136 boxes + 26 slanted stair treads), spawns (18 + 20), 32 armoury pickups (20 M4A1, 12 AWP), bounds, pit floor z=-64, plateau z=224. Source: GameBanana file 463217 BSP decompile, cross-checked three ways.
- DEVIATION: stair treads are boxed approximations (165 boxes, volume within 0.04%). Slanted collision is stepped.
- DEVIATION: flat material colors instead of the the source texture set WAD textures. The WAD textures are not redistributed.
- DEVIATION (phase 1): water trench is non-solid and has no swim physics.
- Team split of spawns: Red (T) = the 20 info_player_deathmatch spawns (east), Blue (CT) = the 18 info_player_start spawns (west), per the reference layout (slice 2b flip). The BSP has no team tags; the assignment follows the entity classnames.
- DEVIATION: 16 infodecal entities and light_environment are not rendered as decals/lightmaps.

## Gameplay
- VERIFIED: weapon base damage, clip size, rate of fire, price-independent stats for 24 firearms (a public weapon-stats database).
- UNVERIFIED: recoil constants, spread constants, reload times, range modifiers, armor penetration ratios, Dual Elites values, M4A1 silencer-off values, bhop cap.
- UNVERIFIED: hitbox sizes and hit-group multipliers (recalled).
- DEVIATION: aim-mode first. No buy menu, economy, bomb or rounds. Match is frag-limit 30, respawn 3 s.
- DEVIATION: sim runs at 100 Hz (matches the reference server tick, approved 2026-12-02); snapshots 20 Hz. Lag compensation window is 16 ticks.
- DEVIATION: no grenades, no sounds (phase 1) unless later added.

Each UNVERIFIED row gets closed by sourcing the reference implementation value or recorded as an open deviation.

## Harness results, movement (800-frame scripted run against the reference server)

- VERIFIED exact (under 0.005 units, 0 velocity error) for frames 0 to 567: ground accelerate/friction (stop speed 75, friction 4), air strafing, stairs, walk-off ledge, air duck, unduck, duck-walk, landing.
- VERIFIED: post-jump slowdown. A 1315.789428 ms timer starts at each jump, counts down 1 ms per ms, and while on the ground scales horizontal speed by 1 - timer * 0.00019 after friction.
- VERIFIED: ducking in the air raises the feet by 18 so the hull centre stays put; unducking in the air lowers them by 18.
- VERIFIED: a trace that never leaves solid reports fraction 0 (wall stops).
- CHANGED: edge friction is not applied (none observed at a plateau edge). UNVERIFIED at other edges.
- VERIFIED: a jump made while the slowdown timer still runs launches with vertical speed scaled by 1 - timer * 0.00019.
- RESULT: the full 800-frame run (stairs, air-strafe, duck-walk, four bunny hops) now matches: max position error 0.004 units, velocity error 0. Not exercised by this run: walk-key speed scaling, duck transition on the ground at speed, slopes, water.
- Tick rate: 100 Hz now, matching the reference server.

## Resolved: ground duck and unduck (third scripted run, 310 frames, normal-client framing)

Re-ran with normal-client framing (10 ms frames, standard button flags). The reference's ground duck is a state machine, not an instant switch:

- Press on the ground: duck collision hull and 0.333 command scaling apply at once (speed decays 250 -> 83.25 = 250 x 0.333 under friction), but the ducked flag and origin snap wait out a timer measured at 0.42 s (10 ms frames).
- The feet stay on the floor through the whole transition; the origin snaps down 18 when the timer expires.
- Release after the snap: unduck is instant, feet stay put. Release before the snap: the player pops 18 into the air and falls back over ~0.2 s (gravity 800), because the unduck lifts the origin 18 while the matching -18 snap never happened.
- Jump out of an unfinished ground duck: the 18-unit hull shrink and the ducked flag land on the frame AFTER the jump (the duck update runs before the jump within a frame).
- The reference re-categorizes after unduck, so the popped player gets air physics (no ground friction/acceleration) on the pop frame itself.

The sim now ports all of this (ducking/duckTime/duckRise on PlayerMove). All three harness runs match: 800-frame mixed run (0.004 max pos error, 0 vel error), 313-frame air-duck/jump run (0.007, 0), 310-frame ground-duck run (0.001, 0).

Still UNVERIFIED: walking off a ledge mid-transition, and duck hitbox timing during the transition.

## Slice 2g movement, batch 1: walk-key, diagonal, jump/air (recorded 2026-12-03)

Recorded on the stock reference server at 100 fps with the USP in hand (maxspeed 250). Replays: packages/sim/test/movement-harness.test.ts (expected values quoted from the recordings, tolerances 0.02-0.05).

- VERIFIED: walk-key. A 130 command (0.52 of 250) accelerates 6.49, 10.00, 13.49, then +3.5 per frame (6.5 accel minus 3.0 friction below the stop speed) and caps at 129.99. The sim's order (cap the command at the weapon speed, then scale by 0.52) reproduces the single-axis recording to 0.02. The WALK_MULT 0.52 constant is VERIFIED for a forward command. Server response to a diagonal walk command is VERIFIED below. What stays [R] is the command magnitude the reference CLIENT sends for a diagonal walk (the sim's walk key yields 130 total on a diagonal: cap at maxspeed, then x0.52); the server side only sees the command magnitude, so this is client input shaping, not server physics.
- VERIFIED: diagonal command. forwardmove 250 + sidemove 250 is clamped to the maxspeed 250 by magnitude (first frame 12.5 split 8.83 / 8.83), then follows the same accel/friction curve. Superseded by the clean open-floor rerun below.
- VERIFIED: jump launch 268.32 (260.32 after same-frame gravity), gravity 800, air accel capped at wishspeed 30 (first jump frame 24.99, then 30.00 flat), landing, and the post-landing slowdown recovery curve (ground ratio 1 - t * 0.00019) reproduce the 140-frame jump recording.
- VERIFIED (duck view height, 2g-duckview): the view offset is recorded per frame. Press at frame 60 on the ground: the eye sinks over 40 frames along a smoothstep (3x^2 - 2x^3 of elapsed/400 ms), the origin snaps down 18 on frame 101 with the view offset jumping +11.99 so the eye stays continuous, and unduck restores the standing view in one frame. Eye height above the feet: 53 standing (offset 17 over the hull centre at 36), 30 ducked (offset 12 over the centre at 18). The sim's linear ramp is replaced by the smoothstep, and EYE_STAND/EYE_DUCK change from the recalled 64/28 to the measured 53/30 (this moves the bullet origin and the client camera). Replay: eyeHeight in movement-harness.test.ts, 0.03 tolerance.
- VERIFIED (bhop cap, 2g sweep): the 1.2x cap is not an invention. It is the reference's jump-speed clamp (PM_PreventMegaBunnyJumping): at the jump, horizontal speed above 1.2 x weapon maxspeed (300 for the USP) is rescaled by 0.8 x cap / speed, so every entry above 300 leaves at 240 (recorded: 309.65 -> 239.97, 442.36 -> 239.99) and an entry below the cap (232.69) is untouched. The post-jump slowdown timer does NOT reproduce this on its own (it only scales ground speed), so the constant stays, renamed MEGA_BUNNY_CAP_MULT with the 0.8 as MEGA_BUNNY_SCALE. The slowdown timer (1315.789 ms, ratio 1 - t * 0.00019) reproduces every recorded landing and chained-hop speed in all three recordings (e.g. 214.61 on the first landing frame of the 311 run). Replay: three recordings, 0.05 tolerance.

## Slice 2g movement, batch 2: diagonal commands, stairs, edge friction, ledge duck (recorded 2026-12-03)

Replays: packages/sim/test/movement-harness.test.ts (0.03 tolerance, every frame simulated).

- VERIFIED: the server clamps a command by its magnitude. |(130,130)| = 183.84 is below maxspeed and caps at 183.84; |(208,208)| = 294 and 250/250 both clamp to 249.99. The clean open-floor 250/250 and 208/208 curves are identical.
- VERIFIED: stairs. On the real map hull the player steps up +32/+16/+16 at 250 u/s with no speed loss and is blocked by the plateau east wall. The sim's collision matches within 0.012, so the boxed-tread approximation is correct and no map-collision fix is needed. General slope physics stays out of scope (the stairs measurement did not need it).
- VERIFIED: edge friction. When the player hull placed 16 units ahead along the velocity finds no floor within 34 units below the feet, friction is doubled (sv_edgefriction 2). At the pit lip it bleeds 249.99 -> 242.49 -> 235.60 ... 208.54 on the ground, then the player leaves the ground and vx stays frozen. Ported in friction(); the 2x multiplier and the 16-unit lead are VERIFIED by the recording, while the 34-unit probe depth is [R] (source reading only: no recording constrains it, mutating it keeps every replay green). The sim previously applied none (the old plateau-edge run did not touch a lip). Measured only for a standing run at 250 u/s straight at the lip (one speed, one angle). Other speeds, oblique angles, and ducked edge friction are UNVERIFIED (the ducked case uses the duck hull for the probe, as the engine does by source reading, [R]).
- DEVIATION (scope): after leaving the lip the recording lands on a slope and slides (frames 283+, vz decays -221 -> -60). That is slope physics, out of scope for this slice; the replay stops at frame 282.
- VERIFIED: duck-hold decel and the release frame. Holding duck with no move command decays speed by friction only (162.65 -> 0, 3.0 per frame under the stop speed); the duck completes with the origin 18 lower and the hull 31.9 tall in the recording; on release the unduck is instant and the very first frame is still scaled 0.333 (accel 4.16) because the reference scales the command before its duck update; full acceleration follows (98.37 by +10 frames). The sim scaled the release frame by the new state (12.5); it now scales by the prior state.
- NOT RECORDED (UNVERIFIED): duck-walk off a ledge, duck-walk at an edge with friction, and a blocked unduck under a low ceiling (no synthetic-ceiling fixture was recorded). The ledge-duck recording is a ducked idle 25 units from the lip, not a duck-walk over it.

## Match flow: freeze time and team picking (Dec 2)

- UNVERIFIED: freeze time is 3 s (FREEZE_SECONDS = 3 in packages/sim/src/constants.ts), recalled from the reference's default mp_freezetime, not measured against the reference server this session.
- DEVIATION: team selection is manual (Red/Blue picker) with auto-balance only as an opt-in host setting (off by default, row 1.175), bots optional (0-6 per team), and the match refuses to start until both teams have at least one player. The reference auto-assigns on join and auto-balances; this shape is the owner's explicit product decision (Dec 2), not a fidelity miss.
- Player-facing team labels are RED (east spawn side, info_player_deathmatch, spawns facing west, glock) and BLUE (west spawn side, info_player_start, spawns facing east, USP); internal code keys remain T/CT and are never rendered. VERIFIED layout per the reference arena (slice 2b flip, 2026-12-03): the map loader previously had the sides swapped.

## Gunplay harness run 1: glock (duzguns probe, Dec 2)

New reference probe (duzguns.amxx, outside the repo): two fake clients, shooter driven via RunPlayerMove with toggled IN_ATTACK, Ham_TakeDamage logged on the target, per-frame clip + pev_punchangle + target health in duz_guntrace.csv. Geometry cross-check: the sim's block map and the reference agree on wall distances to the unit along the test corridor (240u and 1588u tracelines identical).

- VERIFIED: glock fire interval is exactly 16 frames at 100 fps (375 rpm), not 15. Sim updated (was 400 rpm).
- VERIFIED: pev_punchangle stays 0.00000 through sustained fire: the reference has no view punch on the glock. Sim glock recoil zeroed (was 1.2/5). Other weapons still UNVERIFIED (their sim punch stays for now).
- VERIFIED: chest/arm damage 23.0 at 128u, 18.0 at 512u, 13.0 at 1024u (float prints read 22.99/17.99/12.99). Fits damage 25, rangeMod 0.725 with origin-to-origin distance within float error. Sim updated (was 0.75, ray distance).
- DEVIATION fixed: damage.ts used muzzle-to-hit distance; measured behavior matches origin-to-origin.
- OBSERVED, not yet ported: after ~6 rapid shots at 512-1024u the glock stops hitting a torso entirely (accuracy collapse). Sim's accuracyFactor (0.35 + shots^3/200, cap 2.5) is UNVERIFIED against this; spread constants UNVERIFIED; head multiplier and armor ratio UNVERIFIED. Semi-auto toggle confirmed: holding attack fires once (press edge), so the probe toggles.

## Slice 2b: M4A1 + AWP gun cores (recorded 2026-12-03 on the stock reference server)

Replays: packages/sim/test/m4a1-harness.test.ts and awp-harness.test.ts. Expected values are quoted from the recordings as spec 003 and issue #3 carry them (harness CSVs stay out of the repo), asserted at the gun seams (tryFire, tickGun, startReload, secondaryAttack, currentSpread) plus computeDamage and the game's zoomed maxspeed.

M4A1:
- VERIFIED: damage 32 (31 at 512u, stomach 38.74, legs 23.24 with the -0.01 hook artifact), cycle 9 frames. rangeMod 0.97 is consistent with the 512u spot check, but one floored point only brackets it (not an exact fit). The recalled 33 base is replaced.
- VERIFIED: silencer. SecondaryAttack toggles it and blocks firing for 2.0 s; silenced damage 33 (MORE than unsilenced), rangeMod 0.95.
- VERIFIED (rig) / source-read, rig-consistent (mechanics): accuracy. All source reads below are from the STOCK (non-REGAMEDLL_FIXES) build. m_flAccuracy is a stored value: Deploy writes 0.2, a successful reload start re-arms 0.2 and zeroes the shot counter (source-read, rig-consistent), and after each shot it is replaced by min(1.0, floor(n^3 / 220) + 0.3) with n the post-increment integer counter (source-read formula, rig-confirmed ordering). The reload branch sits behind the attack cycle (source-read: no reload mid-cycle or during the 2 s silencer lock) and trigger release clamps the shot counter to 15 with decay resuming after 0.4 s (source-read, rig-consistent: a 30-shot spray and a 0.75 s pause fires 1.0, 0.3, 0.3). Idle decays only the counter, never the stored value: after a spray to the cap and 1.5 s idle the next shot still fires at 1.0 (cone 0.0203), the one after at 0.3 (cone 0.0063) (rig, 2026-12-03). The first shot after a deploy fires at 0.2 exact; "spaced shots settle at 0.3" is the 1-shot case only (m4pershot per-shot series, 2026-12-03). Standing spread 0.02*acc is 0.004 on the deploy shot, 0.006 for the rest of shots 1-7 and 0.02 from shot 8 (m4scatter2, 30 shots; m_flAccuracy dumps 0.3 flat through shot 6, 1.0 from shot 7's post-shot read). The measured deviations (0.00442, 0.01476) sit inside those cones; the draw is constant per run, so the tests assert the cone, never draw variety. Silenced standing 0.025*acc VERIFIED. GAP: dry-fire clicks do not touch the shot counter or the stored accuracy in the port; the stock build's dry-fire counter handling is unobserved (a dry click only sets the 0.2 s attack lock).
- CONSISTENT, not envelope-fitted: move (>140 u/s) 0.035+0.07*acc and air 0.035+0.4*acc; measured draws land at 0.6-0.75 of those bounds. Spread branch order: air, then >140 u/s, then stand. The 140 threshold applies only to the spread branch.
- VERIFIED: KickBack stand set (0.65,0.35,0.25,0.015,3.5,2.25,7) for shots 1-6 including the 3.5 cap at shot 6.
- VERIFIED (follow-up, 2026-12-03, issue #3 comment 7375418049): KickBack duck (0.6,0.3,0.2,0.0125,3.25,2.0,7), move (1.0,0.45,0.28,0.045,3.75,3.0,7) and air (1.2,0.5,0.23,0.15,5.5,3.5,6): m4duck/m4move/m4air runs, 6/6 shots within 0.00001, clamps exact. The earlier note that fake clients cannot duck was retracted after a rig fix. Kick branch order is move (ANY 2D motion, velocity > 0) -> air -> duck -> stand; running jumps use the move set; landing clamps the punch down to the standing clamps. The SPREAD branch keeps the > 140 threshold.
- VERIFIED: stand kick replay m4stand-20261203 (pitch/yaw at each shot frame s1-s6 and the following decay frames), quoted in m4a1-harness.test.ts.
- VERIFIED: reload 3.05 s (m4rel2: tap frame 323, refill frame 629, 305 net frames). Maxspeed 230 stays [R] (not measurable on the rig).
- VERIFIED (source): a shot blocks the secondary timer (zoom, silencer) for the whole cycle on M4A1 and AWP only (weapon flag shotBlocksSecondary; other scoped weapons and the USP are not changed by it).
- VERIFIED (awprezoom-20261203, issue #3 comment 7375483493): AWP zoomed 40 then 10, shot at 10, auto-restore after exactly 146 frames to fov 10 (the zoom held at the shot, not one step back).
- Kick clamps for the duck (3.25/2.0) and move (3.75/3.0) sets are asserted directly in tests; their per-shot rows are the builder's recordings, cited rather than quoted.
- FireBullets3 range 8192, penetration 2, 5.56mm: carried as data; the penetration count is verified in slice 2f.

AWP:
- VERIFIED: damage 115 (113 at 512u scoped, zoom-independent), rangeMod 0.99, clip 10, reload 2.5 s, cycle 146 frames, maxspeed 210 and 150 zoomed (the sim's hardcoded 150 scoped cap now follows the weapon's zoomSpeed; other scoped weapons keep 150 as [R]).
- VERIFIED: zoom FOV 90 -> 40 -> 10 -> 90 with a 0.3 s cooldown per toggle; firing zoomed drops to 90 for the bolt cycle and restores the zoom held at the shot when the primary cooldown expires; reload while zoomed unzooms.
- VERIFIED: unscoped standing spread 0.081. SOURCE CONSTANT (scoped scatter is sub-resolution on the constant-draw rig): scoped stand 0.001, duck 0.0, >10 u/s 0.1, >140 u/s 0.25, air 0.85; unscoped adds 0.08.
- VERIFIED: punch is a flat 2.0 up per shot, no lateral, no cap.
- FireBullets3 range 8192, penetration 3, .338 Magnum: carried as data; verified in slice 2f.
- VERIFIED: the global punch decay, len -= (10 + len*0.5)/s per frame (spec 003, PM_DropPunchAngle, verified to 4 decimals against per-frame CSVs). The sim used 5 for the coefficient; it now uses 0.5. No weapon with punch had been recorded before this slice.
## USP (slice 2c, issue #4; stock reference server, harness runs of Dec 3 2026)

Replays: packages/sim/test/usp-harness.test.ts. Expected values are quoted from the harness record on issue #4 and spec 003, never from the sim's own formulas.

- VERIFIED: damage 34 unsilenced / 30 silenced, rangeMod 0.79 both modes, 15-frame semi cycle both modes, silencer toggle 3.0 s (the 3.13 s alternate source branch is ruled out). Held trigger does not re-fire.
- VERIFIED (m_flAccuracy readout): accuracy starts 0.92, shot 1 leaves it at 0.92 (first-shot skip), then ~0.036 per shot at the 16-17 frame cadence (0.884, 0.848, 0.813, 0.777, 0.741), floor 0.60, cap 0.92. Fire with the current accuracy, then update. The sim uses 17-tick spacing to reproduce the harness clock, as the glock tests do.
- VERIFIED (consistency level): cone = factor x (1 - acc), every measured draw inside it. Unsilenced stand 0.10, duck 0.08, move 0.225 (any velocity above 0), air 1.2; silenced stand 0.15, duck 0.125. Draws cluster near-constant per phase, so these are envelope checks, not fits.
- [R] source-read, not harness-measured: silenced move 0.25 and silenced air 1.3.
- VERIFIED: view punch KickBack(2.0,0,0,0,0,0,0): flat +2.0 pitch per shot, no lateral, no cap; -2.00 on shot 1, -4.32 by shot 12 at 16-frame cadence under the global decay.
- DEVIATION fixed: the sim's punch decay used (10 + len*5) per second; the reference rule is len -= (10 + len*0.5) * frametime. Replaying the recorded USP punch accumulation requires the reference rule. Applies to all weapons with punch; their own values remain UNVERIFIED.
- VERIFIED: reload 2.7 s (harness, Dec 3 2026: 270 frames exact; issue #4 comment 7375417492).
- [R] maxspeed 250 (source-extracted; not measurable on fake clients).
- Silencer mode flips when the toggle starts (secondary attack, same input as scope) and blocks fire for 3.0 s; the flip happens at toggle START (source-pinned, issue #4 comment 7375417492).

## Slice 2f: wall penetration (recorded 2026-12-03 on the stock reference server; issue #5)

Replays: packages/sim/test/wallpen-harness.test.ts (damage seams traceShot and computeDamage on the real arena BSP) plus one game-seam test in game.test.ts. Expected values are quoted from the harness record on issue #5 (comment 7376842580) and the reference table (comment 7376938972), never recomputed from the sim. Harness CSVs stay out of the repo (2f-wood-pos, 2f-wood-usp-neg, 2f-wood-glock-neg, 2f-statue-neg, 2f-trench-neg, all 20261203).

- VERIFIED: penetration counts AWP 3, M4A1 2, USP 1, glock 1. The pen-1 guns record 0 damage events (4 taps each) through the 8u ledge wall: the count is consumed at entry and the exit never happens. Modelled as: a bullet may start `count` traces, and a wall passes only while another trace remains.
- VERIFIED: per-segment integer truncation. Each travel segment applies int(dmg x rangeMod^(segDist/500)), each surface transition applies int(x dmgMod), and the hit group multiplies last. Recorded chain 32 > 31 > 15 > 14 (M4A1 chest, 15.9u in, 8u wall, 16u out; 3 of 4 taps, D 13.99 hg 2 = 14 applied). One dmgMod product at the end would give 16 and does not match.
- VERIFIED: dmgMod 0.5 on the ledge wall (texture game_fj2dk) and on the statue A shell. Statue A is hollow (~8u front shell, no far shell on y=-496 z=-11): M4A1 4/4 at 14 applied, chain 31 > 15 > 14 over 128u in and 156u out.
- VERIFIED (one case): the entry jump on a concrete-type shell for the 5.56mm round is ~8u (entry -2272.03, retrace start -2264.0). Ported as int(ammo power x material power decay) = int(35 x 0.25) = 8. The 35 is [R] (below); the 8 is what was measured.
- [R] reference source (issue #5 comment 7376938972), not measured: damage modifier table concrete 0.5 (default), wood 0.6, metal 0.2, grate 0.4, vent 0.45, computer 0.45, tile 0.3; power decay concrete 0.25, metal 0.15, grate/vent 0.5, tile 0.65, computer 0.4. The table is ported whole and is table-driven; only concrete 0.5 has a recording.
- [R] recalled, not on the issue: ammo penetration power and distance (5.56mm 35/4000, .338 45/8000, 9mm 21/800, .45 15/500) and the rule that the jump plus each travelled segment is charged against the distance budget (a shot stops when it is spent). Budget rule as ported: the full distance travelled to the wall plus the jump is charged against the ammo's distance, not only the in-wall distance (tagged [R], pinned by a budget test). Implication: with the recalled 5.56mm budget of 4000u, an M4A1 shot that travels about 3992u or more before a wall cannot penetrate it. Wood power decay was not given: UNVERIFIED placeholder 0.25 (the concrete value, a fail-safe jump of 8; 1.0 would skip 35u forward). Nothing in the arena classifies as wood, so it is unreachable in-game.
- Material of a hit face comes from the render face's texture (texture-to-material table in penetration.ts); every arena texture falls to the concrete default. Faces are matched by plane and bounds, and a start inside solid (a wall thicker than the jump) re-hits at once and spends another trace.
- Both measured arena walls read 0.5 (concrete-type). The map has no measured non-0.5 fight line, so every non-concrete material is [R] and untested against a recording; the non-0.5 tests use synthetic slabs and hand arithmetic only.
- ACCEPTED (no replay): thick-concrete negative. No same-level >51u concrete line exists on this map: the 64u trench walls are below grade (the trench floor at z=-320 is occluded by the wall top edge at z=-64 from any corridor-floor shooter) and statue A is hollow. Accepted via BSP geometry plus the chain math above; the sim stops an M4A1 (pen 2) and an AWP (pen 3) inside a 64u block on synthetic geometry.
- DEVIATION: players do not stop or reduce a bullet (the first player on the ray takes it), as before this slice; the reference's player-body penetration is not ported. Only the four perfected weapons carry a penetration spec; other guns still stop at the first wall.
- Not harness-measured: AWP through a wall (count 3 is VERIFIED from its gun core; the AWP wall chain follows the same ported rule).

## Row E2: frame-rate independence sweep (replica side, recorded 2026-12-04)

Test: apps/client/test/frame-rate-sweep.test.ts. A game-time-timestamped input
script is replayed through the real client input path (InputSampler latch plus
the rAF accumulator loop from main.ts, TICK = 1/100) at 30/60/90/144/240 fps
and compared against a tick-exact baseline. Scripts: jump, duck-jump,
air-strafe, stop, plus an adversarial non-frame-aligned hold. Measured
(replica only; no rig involved):

- End position, jump apex, end speed: delta 0.000 u / 0.00% at every rate,
  every aligned script. The replica's trajectory is frame-rate independent by
  construction (fixed-dt ticks); the sweep pins the claim.
- Stop timing after key release: 3 ticks early at 30 fps, 1 tick at 60/90, 0
  at 144/240. This is input-delivery quantization (events take effect on the
  next tick inside the frame that receives them, up to one display frame
  early), not sim divergence. Tolerance, justified a priori: one display
  frame at the tested rate (the judge's action-timing guide), floor 1 tick
  (the 10 ms sim quantum); measured max was 1 tick at 30/60 fps (3 ticks at
  30 fps for stop timing, within one 33 ms frame). Whether the reference
  client has the same quantization (one usercmd per rendered frame,
  msec-quantized) is INFERRED pending the cl_dll input read (row E1).
- Adversarial non-frame-aligned hold (W 0.107-1.113 s): end-position shift
  exactly one tick of movement (2.500 u) at 30/60/90 fps, 0.000 u at 144/240.
  Bound justified a priori: one frame of movement at maxspeed (250/fps u).
  Within bound at all rates.

Reference side pending: rig traces of the same scripts at several cmd msec
cadences (~33/16/11/7/4 ms) to measure the reference's own rate coupling;
requested from the harness agent 2026-12-04. Fall-damage coverage comes from
the session-oracle fall fixtures (328u fall, 92u mapdrop; PR #248/#255
branches, not yet on main). Row E2 stays UNCHECKED until the reference
comparison lands.

Note (reviewer, 2026-12-04; recorded, not fixed here): server room.ts hold
ticks repeat the last cmd's seed, and the queue>40 catch-up drop path is
untested (network-driven). Candidates for the E21/E22 latency-injector work.

## Rows E4/E5: spray punch and shot direction across frame rates (replica side, 2026-12-04)

Test: apps/client/test/spray-frame-rate.test.ts. Held-fire sprays and semi-auto
tap scripts are driven through the real client input wiring (InputSampler
latch -> buildCmd via sampleTickCmd, the same sim-loop module main.ts uses)
and stepped directly into the authoritative Game (no network/room layer). E4
here is the SIM punch only: punchPitch/punchYaw on the gun state; the client
view-punch layer (punch.ts) is not exercised by this test. Measured (replica
only; no rig involved):

- Held M4A1 spray, 2 s (22 shots, below the 30-round magazine so the count
  itself is rate-sensitive): identical shot count at every rate. Bound,
  justified a priori: shot ticks within one display frame at the tested rate
  (max(1 tick, 100/fps ticks), the judge's fire-cadence guide, same bound as
  E2). Measured max: 1 tick at 30/60 fps, 0 at 90/144/240 - under the bound.
  Per-shot direction delta 0.0000 deg and sim-punch delta 0.0000 deg at every
  rate (guide: 0.05 deg), with cmd.seed pinned constant so the game rng
  stream draws identically at any rate.
- Semi-auto latch, case A (glock, 10 ms taps pressed AND released inside one
  frame at 15/20 fps, before any tick of that frame samples): exactly one
  shot per tap, 10/10. Goes red if InputSampler.setFire stops latching
  (mutation demonstrated on the real file: 0 shots).
- Semi-auto re-edge, case B (glock held, then released and re-pressed inside
  one 50 ms frame at 20 fps after the 0.2 s cycle cooled): the re-press
  arrives while fire reads continuously true, and only firePresses > 0
  signals the new edge; exactly 2 shots. Goes red under each of two mutations
  demonstrated on the real files: firePresses forced to 0 in
  InputSampler.sample (1 shot), and the firePresses clause dropped from
  game.ts triggerEdge (1 shot).
- Distribution (judge RNG rule): 40 sprays per rate, each with its own
  mulberry32 cmd-seed stream, per-shot cone radius vs the aim forward
  compared to the 240 fps baseline. Bounds, justified a priori: mean within
  max(1% of baseline mean [judge spread guide], 3 SEM of the mean
  difference); std within 3/sqrt(2n) relative. Measured: 30/60 fps mean
  2.09743 deg vs 2.07463 at 240 (tol 0.17928), std 1.09923 vs 1.10191 (tol
  0.08964); 144 fps identical to 240. The small 30/60 fps mean shift is the
  one-tick input-quantization shift of shot timing against the
  accuracy/recovery curve, within the a priori bound.

Reference side pending: 30-round spray rig traces with per-shot trace-forward
vectors at several cmd cadences, requested from the harness agent. Rows E4/E5
stay UNCHECKED until that comparison lands.

## List 4 (E-rows) to master feature list mapping (recorded 2026-12-04)

The master feature list (155 features in 11 areas, rebuilt from the
ReGameDLL source by the fidelity judge; linked from the project roadmap) is
the code/config axis; the E-rows in docs/fidelity-coverage.md are the
experience axis. Each E-row maps to the feature numbers it is the experience
test for (feature numbers are global across areas). E-rows with no master
counterpart are tooling rows.

| E-row | Master features |
| --- | --- |
| E1 input cadence | 147 tick/command rate, 154 input feel |
| E2 frame-rate independence | 147; Movement 1-12 as the measured surface |
| E3 mouse feel | 154; zoom ratio touches 48 |
| E4 view punch/recoil | 28 recoil, 29 punch decay, 14 landing punch |
| E5 shot direction per frame | 30 spread states, 31 scatter distribution, 28 recoil |
| E6 crosshair spread display | 47 dynamic crosshair |
| E7 FOV and zoom | 132 FOV, 48 scoping/zoom |
| E8 view bob | 135 viewmodel bob/sway |
| E9 eye height and crouch smoothing | 6 crouch, 14 landing punch |
| E10 viewmodel anim vs server locks | 39 deploy delay, 26 fire cadence, 135 |
| E11 hit feedback | 88 damage direction, 125 hit/kill sounds, 121 flash/shake |
| E12 death and round-end flow | 90 death, 91 death cam, 100 round-end messages |
| E13 sound timing and Web Audio latency | 53 weapon sounds, 24 footsteps, 125 feedback sounds |
| E14 input-to-photon | 148 prediction, 154 input feel |
| E15 jump feel | 3 jump height/timing |
| E16 stop feel | 1 ground acceleration/friction |
| E17 duck feel | 6 crouch, 7 duck-jump |
| E18 landing feel | 14 landing punch/sound, 13 fall damage |
| E19 reload feel | 37 reload, 38 reload cancel |
| E20 weapon switch feel | 39 deploy delay, 40 switching/quick-switch |
| E21 prediction under latency | 148 prediction, 147 tick rate |
| E22 mispredict counter | 148 prediction |
| E23 interpolation | 149 entity interpolation |
| E24 lag compensation | 150 lag compensation |
| E25 tick and update rates | 147, 152 room-code transport/host model |
| E26-E28 latency/loss/jitter injectors | tooling; serve 148-150, 152 |
| E29 12-client soak | 152; no reference equivalent (master caps at its maxplayers) |
| E30 authoritative-sim location | 152 host model |
| E31 hidden-tab/frame-stall | 153 hidden-tab and frame-hitch |
| E32 multi-client room flow | 152; flow features 106 team join, 108 late join, 96-100 round flow |

Status reconciliation: the master list cannot read the replica's live state,
so its in-scope entries start Unchecked there except 13, 35, 36 (builder
report "Matches", unconfirmed by the judge). Verification status lives here
and in docs/fidelity-coverage.md, not in the master list.

## Row E13: sound event timing and Web Audio output latency (replica side, 2026-12-04)

Two halves, measured separately:

- Event-to-schedule: pinned by apps/client/test/audio-timing.test.ts against
  the real Sfx class. "Zero added delay" means the CODE adds no offset: with a
  fake ctx, start() lands at exactly ctx.currentTime and the envelope ends at
  currentTime + durMs; back-to-back sounds at the same currentTime get
  identical start times (no serialization drift). Total real-world scheduling
  delay (main-thread contention, audio render quantum) is not what this pins;
  it is bounded by the browser reading below plus frame budget. Server-event
  sounds are handled on snapshot receipt (main.ts handleEvent over m.events),
  not on the interpolated render timeline; that path was code-read and is now
  pinned by a source-text test in the same file (fails if event sounds are
  rerouted through interp).
- Output latency: browser-measured on the deployed client
  (duztech.onrender.com) in desktop Chrome 2026-12-04: AudioContext state
  running, 48000 Hz, baseLatency 10 ms, outputLatency 0 ms, total 10 ms -
  inside the judge's <~50 ms guide with 40 ms of headroom. CAVEAT:
  outputLatency 0 on desktop Chrome may mean the platform does not report it,
  so 10 ms is a LOWER BOUND for hardware output latency, not a measured
  hardware figure; Bluetooth audio and other OSes can add much more and need
  their own readings. Raw reading committed at
  docs/fidelity/measurements/e13-audio-latency-2026-12-04.md. Read directly
  via a fresh AudioContext in the page; the new debug hook (window duztech
  debug: audioLatency()) reports the same fields from the live Sfx context on
  future builds. Null fields are unreported, never a zero claim.

Total event-to-ear budget on that platform: one server tick (<=10 ms) +
one-way network + 0 ms scheduling + 10 ms output = well under 50 ms at LAN
latencies; at 100 ms injected one-way latency the network term dominates and
audio arrives as late as every other server-confirmed feedback - consistent
with the E21/E22 latency rows, not an audio-specific divergence.

Reference side: the reference sample set and its timing are closed-client
[U] (issue #53 placeholders); event-to-sample mapping stays accepted as
unknown. Row E13 stays UNCHECKED pending judge confirmation that the C-class
replica-side measurement closes it.

## Rows E10/E19/E20: viewmodel animation end vs server lock end (replica side, 2026-12-04)

Test: apps/client/test/view-lock-timing.test.ts. Two passes: the sim runs on
its own 100 Hz grid (rate-independent) producing one snapshot per tick; a
client replay delivers snapshots after injected transport latency (0/50/100
ms) and drives the REAL client path: onmessage only stores the latest
snapshot (main.ts ~line 336) and viewMotion.onSnapshot runs once per rendered
frame (main.ts:1096), so a motion starts on the first FRAME after arrival and
its end is also perceived on a frame, at 30/60/144/240 fps through the REAL
ViewMotionTracker. Bound derived from the mechanism (judge ruling): anim end within two display
frames of the lock end after subtracting transport latency; lock within one tick of the def (the E10 bolt
lead/lag bound of one tick plus one frame derives from those two rules).
Measured (all deltas latency-subtracted):

- E19 reload (M4A1, 3.05 s): sim lock exactly 305 ticks (def-exact); motion
  duration exactly the def seconds. Anim start after lock start: 6.7-23.3 ms
  at 30 fps (frame-grid phase), 6.7 at 60, 1.1-6.7 at 144, 2.5 at 240 -
  within one display frame at every rate. Perceived end after lock end:
  6.7-23.3 ms at 30 fps, 6.7 at 60, 3.9-6.7 at 144, 2.5 at 240.
- E20 deploy (glock -> M4A1 switch): draw duration == deployMs == 75-tick
  deploy lock (same def). Perceived end after lock end: 23.3-40.0 ms at 30
  fps, 6.7 at 60, 3.9-6.7 at 144, 2.5 at 240.
- E10 fire (AWP bolt): bolt motion == the 146-tick cycle (1460 ms), starting
  on the locally predicted click; the bolt end LEADS the server lock end by
  the click-to-tick gap: 3.3 ms at 30/60 fps, 7.5 ms at 144/240 (within the
  a priori one-tick-plus-one-frame bound).

Mutation demos (local, not committed; listed in the test file): a 0.9x reload
duration dies on the DURATION pin (2745 vs 3050 ms), not the end-delta
assertion - duration and end share the def, so it never isolates the clock
path; an arrival-time-delivery change in main.ts does NOT go red on the deltas (arrival delivery is tighter than the bounds), so it is caught by a source-text pin on main.ts, not by the deltas; a +50 ms motion-start delay keeps durations green and dies on the
start/end-delta assertions (start 73.3 > 34.3 ms, end 106.7 > 67.7 ms at
30 fps; bolt 63.3 > 34.3 ms), isolating the clock path; a +3-tick sim lock
dies on the sim-lock pin (3080 vs 3050 ms). Tick-grid quantization is pinned
by exact equality (lock ticks * 10 ms == def seconds; start tick on the
grid), not by a standalone mutation - TICK_MS is the sim's clock.

Conclusion (judge ruling 2026-12-04): frame-quantized motion starts are kept.
The reference client is equally frame-quantized, [R] cs16-client source: cdll_int.cpp:341-347 (HUD_Frame per rendered frame), view.cpp:175/291/637-651 (frametime-driven clocks), StudioModelRenderer.cpp:841/965/1044 (anim advance by per-frame client time delta), com_weapons.cpp:79-92 (anim start path); that the retail binary matches the decompilation stays INFERRED.
The mechanism quantizes twice (start up to one frame late, perceived end up to
one frame late), so the mechanism-derived bound is two display frames at the
tested rate (66.7 ms at 30 fps), not fitted to data; E20 worst case 40.0 ms and
E19 23.3 ms are inside it. Classification: replica-side measured, not reference-verified. The mechanism argument is independent of the numbers, but the bound text was committed after the data was seen.
Reference lock timing (nextattack columns, rig-readable) and the reference
client's own animation timing are unverified; rows stay UNCHECKED.


## E33 sampling definition (lighting match test, row 1.65) - TO BE PINNED BEFORE ANY SAMPLING

Judge ruling 2026-12-04: the working oracle derives visibility from line-of-sight
traces plus map light values, gated by a 6-pair human-screenshot subset. The
fields below must be filled in and reviewed before any sampling runs. They are
intentionally empty; nothing here is decided yet.

- Probe set: 24 attacker-victim pairs, chosen a priori before bake tuning
  (categories: victim in deep shade from lit ground, victim lit from shade,
  shade boundary, long sightline). Pair list: TBD.
- Human-check subset: 6 pairs, chosen a priori spanning the proxy's range,
  including the deepest shade and boundary cases. List: TBD.
- Exact probe point on the victim: TBD.
- Eye height and view direction for the attacker: TBD.
- Victim light value: point sample vs small-area average, and the area: TBD.
- Data handling: derived numbers only; raw map light data stays private in the
  rig and is never committed.
- Rule: if the proxy disagrees with a human capture on any of the 6 pairs, the
  proxy loses and the test waits on human captures for all 24.

## Row E2, reference side: replica vs rig at command cadences 10/33/16/11/7/4 ms (2026-12-04)

Test: packages/sim/test/cadence-oracle.test.ts, fixtures packages/sim/test/fixtures/oracle/cadence
(rig traces from the harness agent, commit 76af9ea on test/oracle-weapon-times, copied here
unchanged). Reference = ReGameDLL on retail HLDS, per-command msec 33/16/11/7/4 against a
msec-10 control, same simulated duration, time-aligned by cumulative msec. The replica always
steps 10 ms ticks. Each reference row (state after command i, at cumulative T_i) is compared to
the replica state at T_i, linearly interpolated between the two bracketing ticks. Tick k takes the
steering of the command in force at 10*(k-1) ms and the OR of buttons over the tick window (the
client's press latch, #257). Stretches that meet map geometry the arena lacks are excluded (accel
2990 ms, airstrafe 990 ms, as in oracle-differential.test.ts).

A priori bounds (judge pass-bar rules, set before looking at these numbers): end-of-run position
within 1 unit, jump apex within 1 unit, speed ~1% (2.5 u/s of 250).

Measured (VERIFIED against the reference rig, replica side vs reference traces):
- Control msec 10: exact (max delta 0.00 in velocity, position, height; duck flag identical).
  This also validates the alignment method.
- Jump apex: replica 44.95-44.99, reference 44.99-45.00 at every cadence (|delta| <= 0.03). Within bound.
- End height: <= 0.73 u everywhere. Within bound.
- End speed: 0 on accel/decel/duckwalk/jumpduck. Airstrafe (end state still airborne, turning):
  1.2 u/s at 4 ms, 3.9-4.8 at 7/11/16 ms (exceeds 2.5), 11.1 at 33 ms.
- End position: within 1 u at jumpduck (all cadences), accel 7 ms (0.52), duckwalk 11 and 7 ms.
  EXCEEDS 1 u elsewhere: accel 33/16/4 ms = 5.97/2.95/1.47; decel 33/16/11/7/4 =
  7.00/3.62/1.22/1.43/1.67; duckwalk 33/16/4 = 6.64/1.37/1.25; airstrafe 33/16/11/7/4 =
  12.24/3.77/1.65/2.32/1.89. The harness summary quoted a worst drift of 17.4 u (airstrafe, 33 ms) from
  its own comparison; this test's end-of-run figure for that cell is 12.24 u (different
  alignment and metric, not reconciled here).
- Duck flag timing (transient): reference duck flag flips up to 33 ms off the replica's at
  coarse cadences (duckwalk 33 ms: 33 ms at 660 ms into the run; jumpduck: 22-66 ms total
  mismatch). These are quantization of the reference's own duck state at command granularity;
  the replica flips on its tick grid.
- Transient maxima (informational, not bounded): velocity deltas up to 130-230 u/s and height
  deltas up to ~19 u occur for one or two samples around jump start (the jump impulse is a step)
  when the press lands in a different 10 ms tick than the reference's command; the end state
  recovers to 0.

The 17.4 u vs 12.24 u difference (reconciled): 17.35 u is reference(10 ms) versus
reference(33 ms) on airstrafe over the FULL 1815 ms run, including the stretch after the
ledge landing at ~1683 ms where the arena has no matching geometry (reproducible from the two
out.csv files; the growth is mostly after the ledge). 12.24 u is replica versus reference(33
ms) on the 990 ms pre-ledge window only. Different quantities, different windows.

Where the gap comes from (corrected after review; an earlier draft of this section attributed
it all to the reference): the reference's OWN cadence drift (33 ms vs the 10 ms control,
time-aligned on the test windows, reviewer recompute on the committed fixtures) is accel 0.97 u,
decel 2.00 u, duckwalk 1.70 u, airstrafe 5.62 u (L-inf; 6.96 u Euclidean), jumpduck 0.00 u. That is
well under the replica-vs-reference exceedances (accel 5.97, decel 7.00, duckwalk 6.64, airstrafe
12.24 u at 33 ms). The remainder is mostly REPLICA-side tick-grid quantization of the coarse
command stream: each 33 ms command lands for 30 or 40 ms on the fixed 10 ms tick grid, and with
per-command yaw changes that jitter compounds (reviewer: the replica driven by the 33 ms stream
versus the 10 ms stream differs 17.86 u in x for airstrafe, ~5.0 u for accel and decel). So the
exceedances are NOT all reference-side.

Interpretation and ruling (judge, 2026-12-04, made before the split above was measured): the
reference's cadence dependence is authentic (pm_shared.cpp:3168 frametime = cmd.msec * 0.001;
duck timers decrement by cmd.msec at 3093-3134; FIXES+ADD only compensates the jump-stamina
restore rate; [R] source read, retail binary match INFERRED). The replica matches the reference
exactly at 10 ms. DECISION: 10 ms (the 100 fps reference condition) is the replica's single
reference condition; no variable-dt stepping and no per-command msec in the sim. The gaps at other
cadences are an ACCEPTED DIVERGENCE from exact parity (Karim-visible), measured and bounded as:
at 33 ms accel 5.97 u, decel 7.00 u, duckwalk 6.64 u, airstrafe 12.24 u; airstrafe 1.65 (11 ms),
1.89 (4 ms), 2.32 (7 ms), 3.77 (16 ms); duck-flag timing up to 33 ms (duckwalk), 22-66 ms total in
jumpduck. NOTE for the ruling: the replica-side share (tick-grid quantization of coarse streams)
is not authentic reference behavior and is part of what is being accepted; whether it should be
reduced (for example by sub-tick command timing) is an open question, not decided here.
Justification for accepting: fixed-tick authoritative design per Karim (same physics for everyone
in a room), movement constants rig-verified at 10 ms, 100 fps is the reference competitive
standard; the frame-rate to command-msec mapping for real players is INFERRED, not measured.
PINNED_EXCEEDANCES in the test are labeled accepted divergence, not tolerances.
Precision notes: jump apex differs by at most 0.03 u (airstrafe 16 ms: 0.024); accel 11 ms end
position is 0.9973 u, essentially at the 1 u bound (inside it).
Not covered: fall damage, rate-capped clients, stop distance beyond decel.

## Row E2, production-shaped cadence replay (2026-12-04)

CORRECTION (same day, before merge): the replay described first below applies each command's state to
its own window, i.e. candidate B (sample at the frame boundary, apply forward). The current loop
(candidate A) samples at the frame callback and applies backward, one frame early, and measures worse
at every cadence except airstrafe 33 ms and jumpduck. Candidate A, endXY vs authentic end drift:
accel 33/16/11/7/4 = 3.93/4.55/4.00/4.48/3.97 vs 0.97/0.45/1.50/1.98/1.47; decel 5.50/2.38/6.22/1.57/4.17
vs 2.00/1.38/3.72/1.07/1.67; duckwalk 5.86/3.63/4.71/4.04/3.75 vs 1.70/0.54/2.21/1.54/1.25; airstrafe
5.54/3.26/3.37/2.92/3.64 vs 5.62/1.65/1.89/1.28/1.99 (end speed 28/12.8/12.8/11.2/8.0 u/s). So today's
production exceeds the authentic envelope at nearly every non-control cadence; candidate B closes
16/11/7/4 ms and jumpduck but NOT the four 33 ms cells. Valid only under the assumption that the
physical key timeline is consistent with the reference's window-start sampling (each state change
happened before the sample that first shows it); the fixtures carry no physical event times.
The KNOWN_DEFECT numbers below are candidate-B numbers.

Test: apps/client/test/cadence-production-path.test.ts. Judge ruling: the production client emits one
wire Cmd per 10 ms tick (main.ts simTicks, sim-loop.ts; [R] replica code-read), so coverage weights
do not apply and the replay must drive the real path. It does: the same cadence fixtures, key and
yaw state set as the event handlers do (InputSampler.keyDown/keyUp), one rAF-style frame of msec ms
per reference command window through the real TickAccumulator.advance, real sampleTickCmd, stepPlayer.
At 33/16/11/7/4 ms that is 30.3/62.5/90.9/142.9/250 fps; several ticks of a frame share its input
state. Same pre-ledge/test windows and time alignment as cadence-oracle.test.ts. Pass bar (judge, set
before the result): replica-vs-reference(M) within the authentic reference(M)-vs-reference(10 ms) drift
for the same cell and window.

Measured (L-inf end-of-run, units; replica vs authentic ref-vs-ref10):
- Control msec 10: exact everywhere.
- 16/11/7/4 ms: every cell within the authentic drift (replica equals it to 0.01 in most cells;
  e.g. accel 0.45/1.50/1.98/1.47, decel 0.12 vs 1.38 at 16 ms, airstrafe 0.26-1.99 vs 1.28-1.99).
- jumpduck: 0.00 at every cadence, same as the authentic drift.
- 33 ms (30.3 fps) EXCEEDS the authentic drift in four cells: accel 3.47 vs 0.97, decel 4.50 vs
  2.00, duckwalk 4.14 vs 1.70, airstrafe 8.58 vs 5.62 (Euclid 8.59 vs 6.96). Airstrafe end speed
  delta 15.0 u/s at 33 ms (4.8, 5.6, 3.2, 1.9 at 16/11/7/4 ms; bound 2.5 u/s; the authentic speed
  envelope was not computed).
- Jump apex within 0.02 u and end height within 0.73 u everywhere.
Versus the coverage-less harness replay (cadence-oracle.test.ts): the production path is better at 33 ms
(accel 5.97 to 3.47, decel 7.00 to 4.50, duckwalk 6.64 to 4.14, airstrafe 12.24 to 8.58) and at 16 ms,
and equal at 11/7/4 ms. Remaining cause (INFERRED, consistent with the numbers): a command's input
state applies to the ticks whose end falls in that frame's window, up to one 10 ms tick off the
reference's per-command boundary; at 33 ms frames that is up to 4 ticks sharing one state.
Per the judge's conditional ruling, REDUCE stands for the four 33 ms cells (KNOWN_DEFECT in the test, measured
values pinned, not tolerances); the fix must align the production path itself, not coverage weights, and
is not designed here. 16/11/7/4 ms and jumpduck close as authentic-drift-only under the 10 ms ruling.

Caveats recorded at merge (reviewer): (a) the 16/11/7/4 ms "within envelope" cells under candidate B are
mostly tautological: the replica matches reference(10) exactly, so replica-vs-reference(M) equals
reference(10)-vs-reference(M) wherever tick and input alignment do not differ; only the 33 ms cells plus
decel-16 and airstrafe-16 carry information. Close those rows as "authentic-drift-only", never "passes
the production path". (b) There is no velocity bar: end speed is printed, never asserted, and no
authentic speed envelope is computed; airstrafe end speed is 14.99 u/s at 33 ms, 4.80 at 16, 5.60 at 11
against the earlier 2.5 u/s bound, so velocity for those cells is unjudged. (c) The four 33 ms
KNOWN_DEFECT pins go red when a fix lands; flip them to the post-fix re-measure. (d) The test calls
stepPlayer directly (maxSpeed 250, no solids) rather than main.ts predictStep.

### Row E2, authentic speed envelope (2026-12-04)

Judge ruling: compute the authentic end-of-run speed envelope in-test, reference(M) vs reference(10 ms
control) on the same time-aligned windows, from the reference fixtures only, same L-inf-over-components
metric as the replica's endV. Measured (`apps/client/test/cadence-production-path.test.ts`, this branch):

| script | 33 ms | 16 ms | 11 ms | 7 ms | 4 ms |
|---|---|---|---|---|---|
| accel, decel, duckwalk, jumpduck | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| airstrafe | 13.75 | 3.70 | 4.80 | 3.20 | 1.86 |

Only airstrafe ends with nonzero speed; the other scripts end at rest and the two reference runs agree
exactly there. Uniformity re-check of the position-closed cells against this envelope (candidate B
replica endV vs envelope): airstrafe-16 is 4.80 vs 3.70 and airstrafe-11 is 5.60 vs 4.80, so both
REOPEN on speed and join the fix scope; airstrafe-7 (3.20 vs 3.20) and airstrafe-4 (1.86 vs 1.86) sit
on the envelope edge and stay closed. Airstrafe-33 was already open on position (8.58 vs 5.62) and also
exceeds on speed (14.99 vs 13.75). Under candidate A (current production), airstrafe endV is
28.00/12.80/12.80/11.20/8.00 at 33/16/11/7/4 ms, above the envelope at every cadence. Closure rule
going forward (judge): a cell closes only when BOTH the position residual and the end-speed residual
sit inside their authentic envelopes for that cadence; apex and end height stay asserted as today.

### Row E2, candidate C experiment: sub-tick-on-B (2026-12-04)

Judge's corrected sub-tick candidate: B sampling (one state latched at the frame boundary, applied
forward) with exact-duration application on the 10 ms grid - a 33 ms window steps 3 full ticks plus
one 3 ms partial tick carrying the same state, matching the reference's frametime = cmd.msec
application [judge R]. Measured in `apps/client/test/cadence-production-path.test.ts` (phase 'C',
measurement-only block), residuals vs the authentic envelopes:

| cell | pos env | B endXY | C endXY | vel env | B endV | C endV |
|---|---|---|---|---|---|---|
| accel-33 | 0.97 | 3.47 | 5.56 | 0.00 | 0.00 | 0.00 |
| decel-33 | 2.00 | 4.50 | 6.06 | 0.00 | 0.00 | 0.00 |
| duckwalk-33 | 1.70 | 4.14 | 4.49 | 0.00 | 0.00 | 0.00 |
| airstrafe-33 | 5.62 | 8.58 | 7.74 | 13.75 | 14.99 | 5.99 |

Verdict against the judge's decision rule: FAIL. The four 33 ms cells do not come inside both
envelopes (all four stay out on position; three get WORSE than B, airstrafe improves but stays out),
and C regresses four cells that were inside under B, all at 16 ms: accel 1.69 vs env 0.45, decel 1.80
vs 1.38, duckwalk 1.45 vs 0.54, airstrafe 2.29 vs 1.65. What C DOES fix: every speed cell - airstrafe
endV comes inside the envelope at all cadences (33: 5.99 vs 13.75; 16: 1.66 vs 3.70; 11: 0.35 vs
4.80; 7 and 4 exact), where B failed at 16/11/33. C position is better than B at 11/7/4 (near zero)
and worse at 16/33. Per the judge's ruling, the four 33 ms cells go back to the judge for a final
accepted-divergence call with both measurements on record (this table plus the B table above).

### Row E2, final classification (judge, 2026-12-04) - cadence work closed

MERGED B (apply-forward, tick-snapped durations): main.ts sim ticks sample a frame-boundary
snapshot of the input (InputSampler.captureFrame into a dedicated sampler) instead of the live
sampler at the frame callback; prediction and the wire stream consume the identical sample, so the
prediction suite is unaffected. C (sub-tick) rejected: it fails position at 16 ms, the most common
cadence, and is worse at 33 ms; variable-dt-per-frame stays ruled out (contradicts the fixed-tick
design, reintroduces per-cadence physics). Final classifications:

- 10 ms control: VERIFIED (exact).
- 16/11/7/4 position and jumpduck: closed inside the authentic envelopes.
- Airstrafe end speed at 16/11: ACCEPTED DIVERGENCE, measured (B residual 4.80/5.60 vs envelopes
  3.70/4.80; under 2% of typical airstrafe speed). Closing it (C) costs a position regression at
  the same cadences.
- The four 33 ms position cells and airstrafe-33 speed: ACCEPTED DIVERGENCE, measured (B:
  3.47/4.50/4.14/8.58 vs 0.97/2.00/1.70/5.62; speed 14.99 vs 13.75). 30 fps is the tail of desktop
  play; closing requires variable-dt-per-frame, ruled out. These cells will never verify.

The dual closure rule is encoded in CI: cadence-production-path.test.ts pins the accepted-divergence
residuals (position AND speed) and asserts every other cell inside both envelopes, so a further
regression goes red. E21/E22 released in full on this merge, 33 ms conditions included.

USER RATIFICATION 2026-12-04 (Karim, via main): the E2 cadence final classification is ratified as the product call - optimize for 60 fps and above (most monitors are 60/75/90/120). Closed at 16/11/7/4 ms inside the authentic envelopes; the four 33 ms position cells and airstrafe end speed at 16/11/33 stand as ACCEPTED DIVERGENCE with the measured residuals (B: accel 3.47, decel 4.50, duckwalk 4.14, airstrafe 8.58 u and 14.99 u/s at 33 ms; airstrafe speed 4.80/5.60 u/s at 16/11). The 10 ms single-reference-condition ruling and the rejection of variable-dt-per-frame are ratified with it.

Reviewer observations recorded with the B merge (#274, non-blocking): (1) the dead-view ordering
(captureFrame runs after the observer sample while dead) is code-review-verified but not pinned by
an automated test - no client test imports main.ts, so the invariant is comment-level. (2) Narrow
semantic edge: a latch captured into frameInput before death survives until the first tick after
respawn (the old loop ate such latches via the dead-view sample), so a click in the window right
before dying can fire once on respawn. Plausibly intended under accumulate-until-consumed; flagged
to the judge.

### Row E2 follow-up: clicks while dead do not fire on respawn (judge ruling 2026-12-04)

Known defect (found by the #274 reviewer, ruled a fidelity defect): the apply-forward frame
snapshot accumulates latches until a tick consumes them, and no ticks run while dead, so a fire
latch captured before or during death could fire once on the first post-respawn tick. The reference
has no accumulate-until-consumed latch: its dead-view path eats IN_ATTACK while dead (observer.cpp
HandleButtons, spectator target cycling) and on respawn only currently-held buttons count [R]. Fix
(generalized per the judge's scope call): FireLatchGate (sim-loop.ts) consumes ALL of the frame
snapshot's edge
latches on every dead frame and on the respawn transition frame (InputSampler.consumeEdges);
observer.cpp HandleButtons consumes IN_JUMP (line 219), IN_ATTACK (247) and IN_ATTACK2 (254) as
spectator controls, and reload/slot presses reach no weapon code at all because weapon code never
runs for a dead player [R]. Continuously HELD state is not latched and is untouched: a player
holding a movement key, duck or fire at the respawn tick acts on it, also the reference behavior.
main.ts keeps the old loop's dead-view ordering (the observer sample reads the live sampler before
captureFrame). Pins in sim-loop.test.ts: (1) a fire latch captured in the window before death
produces no shot on any tick through respawn; (2) a jump tap in the window before death never pops
on respawn (duck/reload/slot share the same latch path, so the two pins cover the class); (3) the
dead-view ordering consumes live-sampler clicks while dead; (4) held-through-death fire resumes.

## Row 1.59 (E8 view bob): the cl_bob value (judge ruling, 2026-12-05)

DECIDED 2026-12-05 (judge): cl_bob = 0.01 (SDK view.cpp:1720-1722 default [R]). The 0.002 table
value is rejected as unsourced. Retail-client confirmation stays [U] under the closed-client
caveat; the optional reference-footage A/B may revisit, non-blocking. Row label unchanged
([R] source-read, replica ported, independent verification pending).

## Texture-material rows: the default-class rule (judge ruling, 2026-12-05)

DECIDED 2026-12-05 (judge): texture-material rows resolved by the default-class rule, not
accepted-as-unknown. PM_FindTextureType returns CHAR_TEX_CONCRETE for names absent from
materials.txt (pm_shared.cpp:136-166); the 12-03 census recorded Az*/game_fj2dk/out_rk5 absent
and OUT_SNBAG2 = dirt. Port maps the listed names to concrete, snbag to dirt. [R] source-read,
independent verification pending.

## Row E29: 12-client soak bars (judge ruling, 2026-12-05)

DECIDED 2026-12-05 (judge): E29 bars re-based. Snap size: invented 4096 B bar replaced by a
link-budget ceiling - max 10 KB/snap at 20 Hz/12 clients (200 KB/s per client, about 1.6 Mbps,
broadband-safe, ~2.5x the measured 7.47 KB max); no optimization work until client count or rate
changes. Tick budget: judged on distribution, not max - mean <= 1 ms, p99 <= 5 ms, absolute
ceiling 50 ms; single sub-11 ms process-noise ticks are imperceptible and do not fail the soak.

Reviewer notes (#291, 2026-12-05): the max-tick figure is machine-dependent - the reviewer's
slower box measured 12.6-13.6 ms max (mean 0.49-0.60, p99 2.3-4.9), still inside the ruled
bars; delivery of exactly 100/100 to every client is the measurement, the gate is >= 95% of
best-served with best >= 90; the shared-state deep-equal is 2-way (two clients, up to 50
same-tick pairs), not 12-way.

## Row E31: hidden-tab and frame-stall behavior (measured 2026-12-05; was INFERRED)

Client timing pinned against the real TickAccumulator with main.ts:821's clamp applied
(apps/client/test/hidden-tab-stall.test.ts): a hidden tab credits exactly one clamped frame
(0.1 s) on resume however long the absence (60 s measured); a 200 ms stall credits 0.1 s and
drops 0.1 s; sustained 8 fps runs the sim at 80% speed, 12 fps at full speed (float residue
< 1 tick in 5 s). CORRECTIONS to the row's inferred claims: the slow-motion threshold is 10 fps
(the 0.1 s clamp), not ~8 fps, and the 12-tick accumulator guard never binds under the caller
clamp (at most 10 ticks of credit per frame; the guard is reachable only if the clamp changes).

Server interplay measured on the real transport (apps/server/test/silent-client.test.ts): a
silent-but-connected seat (the hidden tab keeps its socket) PERSISTS - no per-seat timeout
exists (code-verified; the 30 s idle rule deletes only empty rooms); the server keeps
simulating the seat with the starvation rule (fresh ?? last), so the player ghost-runs its
last cmd; snaps keep flowing at 20 Hz; on resume, fresh cmds are consumed (ack advances).
DIVERGENCE FLAGGED for the judge: the reference engine times out unresponsive clients; the
replica never does.

## Row E34: client-timeout parity (ruled 2026-12-05)

DECIDED 2026-12-05 (judge): client-timeout parity row added. Reference times out unresponsive
clients; replica must not run permanent ghosts. Spec: unresponsive = stand still and stay
killable (stale-input ghost movement is a defect, fixed under this row); drop and free the seat
at 30 s of silence (value [U], closed engine, rig stopped); room rules (bot backfill,
empty-room idle rule) take over. Hidden-tab policy resolved by default as drop-after-timeout,
flagged to Karim for ratification.

Liveness refinement (recorded with the ruling so the spec wording is exact): silence = no cmds
arriving. The client emits neutral keepalive cmds (seq'd, zero movement, no buttons, the
client's CURRENT view angles, never entering the prediction pending list) while dead or in the
lobby, so a hidden tab drops at 30 s and healthy dead/lobby players do not. That matches the
reference behavior of streaming usercmds in all states. Reconnect/rejoin flows are out of
scope.

Known benign edge (reviewer note, no code change): a keepalive emitted just before a respawn
can be the latest cmd the server acks at the respawn snap, so the first real cmd after respawn
reconciles against it - a sub-tick nudge of the prediction baseline, identical in kind to any
acked cmd boundary and imperceptible in play.

Mechanism note (verified during implementation): the sim runs no movement step on a hold tick
(game.ts:697), so a starved player's position was already frozen; the ghost defect the row
fixes is the repeated BUTTON state (a held trigger kept firing into the silence). The 30 s
drop is unit-pinned with a fake clock (packages/room/test/silence-timeout.test.ts); the real
transport pins stand-still, seat persistence below the timeout, snap flow and resume
(apps/server/test/silent-client.test.ts).

## Bot-body-jam drift: re-baseline ruled 2026-12-05

DECIDED 2026-12-05 (judge, verbatim): "Bot-body-jam drift ruled: re-baseline accepted
(option a). Cause: a295a66 nav-graph regen under corrected lip friction (d7880c5), an
intended fidelity change. Current main 0.0080/0.0209/5 stays under the standing experiential
bars 0.012/0.030, which DO NOT MOVE. Tail tripwire re-pinned from the new per-seed rate at
the same ~1/60 false-red budget (limit ~9); re-baseline event recorded in the file comment
with old/new numbers and cause. Follow-up queued (option b): persistent pile seeds 28/37 are
a reproducible lane artifact; done-when = no seed persistently over ceiling across a repeated
60-seed run."

DECIDED 2026-12-05 (judge, final word): the tail limit is 10. At the stated ~1/60 design
false-red budget, n=60: limit 10 gives P(false red) = 1.00% (compliant); limit 9 gives 2.58%
(over budget, rejected). The old config achieved 0.05% against the same design budget;
matching the achieved rate was considered and not adopted.

Corrected rate accounting (implementer's correction, carried in #297's file comment): the
baseline dataset is the SAME 60 seeds measured at two commits and pooled - a295a66 with 4
over the line and current main with 5, i.e. 9/120 = 0.075 pooled (NOT 120 independent seeds;
an earlier wording of the ruling described it as a "120-seed run" and was corrected). The
governing single-run rate is 5/60 = 0.0833 on current main; the tail limit is pinned against
the HIGHER observed rate so it stays under the ~1/60 design budget across the measurement
uncertainty (1.00% at 0.0833, 0.47% at 0.075; limit 9 would be 2.58% / 1.33%). Per-commit
distributions recorded in #297: d7880c5 alone 0.0035 / 0.0118 / 0 over (old graph); a295a66
0.0077 / 0.0226 / 4; main 0.0080 / 0.0209 / 5.

Verification of the arithmetic (task agent): n=60, P(false red at limit 10) = 1.00% at
p=5/60 and 0.47% at p=0.075, both exact binomials, matching the ruling's figures. The 60-seed
distribution re-measured independently on current main (verbatim copy of the test's jams()
loop): meanJam 0.0080, meanStand 0.0209, tail seeds 17/28/37/42/54 (5 of 60) - exactly the
ruling's "current main 0.0080/0.0209/5". All four pooled guards pass.

The code/test re-baseline itself (POOLED.tail 5 -> 10, synthetic guard rows, file comment)
lands via the implementer's #297.

## Row 1.169: penetration distance model - divergence CONFIRMED, port ruled (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.169: differential found 7 real deagle reach flips
(first wall 994-999u, inside the 1000u per-segment gate; source ~14-15 dmg on 1182-1384u
lines; AK/M4A1/FAMAS/AWP zero). Earlier AWP/shrink flips confirmed oracle artifacts
(solid-exit march mismatch), gone under same-march. Step-2 ruling confirmed: divergence
closes in its own PR porting the per-segment model; single-wall chains re-pinned unchanged;
the 7 lines become new pins; acceptance = zero real flips on full differential re-run.
Status: port in progress."

Context: the step-1 grid run recorded zero flips (accepted-divergence candidate); the jitter
extension (10 fixed seeds x 6000 random lines within 200u of the spawn/pickup points, 22421
walled lines per weapon over 5 weapons) found the 7 real deagle flips, all 'budget' class -
full detail in coverage row 1.169 and pen-distance-differential.test.ts on the implementer's
pen-distance-differential branch. This supersedes the step-1 "ACCEPTED DIVERGENCE, no port"
outcome recorded there earlier the same day: the divergence is NOT inert and NOT accepted.

## Row 1.169 update: the source pen gate also gates player hits (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.169 update: review of #301 found the source pen
gate also gates PLAYER hits [judge-verified, cbase.cpp:1434 - segment length >
flPenetrationDistance zeroes penetration on any hit; exceeding hit still damages, travel
stops; strict >]. Pre-existing replica divergence (deagle 1100u and m4a1 4100u probes:
replica hits 2 players, source 1). Ruled: folded into #301 with player-pass boundary pins
(900/1000/1100 and 3900/4000/4100 plus one wall-then-players mixed case, oracle-derived
damage); #301 acceptance extended accordingly. Differential oracle blind to player passes;
oracle extension queued as non-blocking follow-up."

Context: extends the confirmed 1.169 port (#301, in review) beyond wall passes to player
passes; the replica previously let a bullet through a second player past the per-segment
distance gate where the source stops it. This is a PRE-EXISTING divergence found by the
port's review, not a regression from the port.

## Lighting r4 human review: shadows-off preferred (2026-12-05)

Karim reviewed the 16 r4 shots (docs/qa/81-lighting-r4, 8 same-camera on/off pairs, replica,
headless CPU render). Judgment: the shadows-OFF shot looks better in every pair. Recorded as
his visual judgment of the replica at the r4 commit only.

DECIDED 2026-12-05 (Karim, confirmed "Yes" to "ship shadows-off as the default look and park
the shadow work"): shadows OFF is the locked default look; shadow work is parked (r5 items:
acne on grazing grey faces, phantom floor band near T spawn). This ADR entry records the
decision; the code default change is the implementer's lane and is not made here. This is a replica-vs-replica
preference, not a reference capture, and says nothing about reference lighting.

### Impact of the shadows-off lock on E33 / row 1.65 (flagged, not ruled)

- E33(b) is unaffected: the 6 human screenshots are of the reference game, and the proxy
  cross-check concerns reference light values and victim visibility, not the replica's
  real-time shadow toggle.
- Row 1.65 threshold 4 (cast-shadow edges within 2% of screen width at the fixed cameras) is
  OPEN. With real-time shadows off, the replica casts no shadow edges, so the threshold would
  fail by construction unless the replica's own light bake supplies shade and edges. Needs a
  judge ruling: drop threshold 4, or require the own bake to supply the edges.
- Thresholds 1-3 (binary visibility flips, shade luminance ratio, rater detection rate) depend
  on the own bake's shade, not on the shadow-map toggle, and stand as written.
- The sampling-definition fields below stay TBD; this lock changes none of them.

### Judge ruling on 1.65 threshold 4 (2026-12-05, relayed via Main)

DECIDED: threshold 4 STANDS, unchanged. The reference has no real-time shadow mapping; its cast
shadows are baked lightmap shade, so threshold 4 has only ever been a baked-shade-edge test.
Karim's shadows-off lock parks the real-time r4 layer (an enhancement), not a parity target.
The option-3 own bake supplies the replica's shade edges. Reference edges are derived from map
light-value gradients per route (a), validated by the (b) screenshot subset.

Scope check, answered: the r4 pairs reviewed by Karim were the REAL-TIME toggle (shadow map at
low quality vs shadows disabled, scene renders via buildMap + addLights; no baked lighting
exists in the replica yet). They were not bake comparisons, so the lock does not touch the
own-bake work.

### E33 sampling definition: DRAFT v0 (2026-12-05, awaiting judge review; nothing sampled)

Status: PROPOSED values below are my draft, not decided. The pair list needs the arena geometry
and the rig's private light data to choose a priori; it is not filled here and no sampling runs
until the judge pins this section.

- Proposed attacker eye: victim-independent, feet z + 53 (the same eye height used in the r3/r4
  QA renders), view direction = straight at the victim probe point (pitch free).
- Proposed victim probe point: torso center, victim feet z + 36 (to be confirmed against the
  hull the sim uses for hit tests).
- Proposed victim light value: small-area average, not a point sample: mean of the light value
  over a 3x3 grid of points at 8u spacing in the plane facing the attacker, centered on the
  probe point. Reason: a point sample flips on a single lightmap texel at shade boundaries.
- Threshold 4 (cast-shadow edges): reference edge position per probe camera = where the derived
  light-value gradient along the screen-space ground line through the victim crosses the midpoint
  between the lit and shaded plateau values, projected at the fixed camera; compared to the
  replica bake's edge on the same line, tolerance 2% of screen width. The (b) screenshots
  validate this edge on the 6-pair subset: a human-captured edge more than 2% of screen width
  from the derived edge means the proxy loses for threshold 4 too.
- Probe set (24 pairs) and human-check subset (6 pairs, including deepest shade and boundary
  cases): TBD, to be chosen a priori from map geometry before any bake tuning.
- Data handling and the proxy-loses rule: unchanged from the stub above.

### E33 probe pairs: PINNED 2026-12-05 (judge); nothing sampled

Selection is GEOMETRY ONLY, by script `tools/e33/select_pairs.py` (deterministic, re-runnable;
inputs arena-boxes.json and arena-entities.json). No lightmap or light value was read, and the
replica's own lighting played no part. The only lighting fact used is the sun azimuth (light
travels +x, from the west) from the light_environment entity.

Method: candidate feet positions are the 70 spawn/pickup points plus a 128u grid of standable
floor points (hull +-16, 72u clear). "West-blocker" = distance along -x, at torso height, to the
first box 96u or taller (toward the sun); "open" = none to the arena edge. Shade candidate =
blocker within 192u; lit candidate = blocker beyond 1024u or open. Attacker eye = feet z+53,
victim probe = feet z+36, LOS = no box on that segment, pair distance at least 64u. Candidates
are ordered by sha256 of their coordinates; first 6 per category with distinct victims.
Categories: A deep-shade victim seen from lit ground; B lit victim seen from shade attacker;
C boundary ladder (victim blocker 192-640u, attacker lit); D long sightline (1500u or more).

Known limit (INFERRED, flagged for the judge): sun elevation is unmeasured, so west-blocker
distance is only a proxy for being in baked shade. Whether a pair really sits in deep shade,
lit, or on a boundary is checked against the derived light values only AFTER the pairs are
pinned. If the judge wants category membership verified from light values before pinning, that
is a different (and sampling-adjacent) step and needs an explicit ruling.

| id | category | attacker feet (x,y,z) | victim feet (x,y,z) | LOS dist | victim west-blocker | attacker west-blocker | human subset |
|---|---|---|---|---|---|---|---|
| 1 | A-deep-shade-victim-lit-attacker | (-992, 480, 224) | (-1024, 384, 224) | 101 | 104 | 1608 | YES |
| 2 | A-deep-shade-victim-lit-attacker | (-1408, -384, -64) | (-2560, -128, 48) | 1185 | 112 | 1264 |  |
| 3 | A-deep-shade-victim-lit-attacker | (-1088, -832, -4) | (-1024, 128, 224) | 989 | 104 | 1584 |  |
| 4 | A-deep-shade-victim-lit-attacker | (-1280, 384, 224) | (-2432, 256, 224) | 1159 | 24 | 1176 | YES |
| 5 | A-deep-shade-victim-lit-attacker | (-2304, -1024, 224) | (-2560, -512, -64) | 641 | 112 | open |  |
| 6 | A-deep-shade-victim-lit-attacker | (-1280, -896, 16) | (-1024, 256, 224) | 1198 | 104 | 1392 |  |
| 7 | B-lit-victim-shade-attacker | (-2560, -384, -64) | (-2432, -1024, 224) | 713 | open | 112 |  |
| 8 | B-lit-victim-shade-attacker | (-2560, 896, 224) | (-1024, 896, 224) | 1536 | 1648 | 112 |  |
| 9 | B-lit-victim-shade-attacker | (-2432, 384, 224) | (-1792, -1024, 224) | 1547 | open | 24 | YES |
| 10 | B-lit-victim-shade-attacker | (-2560, 0, 176) | (-1280, -384, -64) | 1358 | 1392 | 112 |  |
| 11 | B-lit-victim-shade-attacker | (-2560, 896, 224) | (-1536, 768, 224) | 1032 | 1136 | 112 |  |
| 12 | B-lit-victim-shade-attacker | (-2304, 256, 224) | (-1408, 512, 224) | 932 | 1192 | 152 |  |
| 13 | C-boundary-ladder | (-2688, -768, 224) | (-1664, -512, -64) | 1094 | 512 | open |  |
| 14 | C-boundary-ladder | (-2688, -640, 224) | (-2304, -256, -64) | 615 | 368 | open |  |
| 15 | C-boundary-ladder | (-896, -512, 224) | (-2368, -672, 0) | 1498 | 304 | open | YES |
| 16 | C-boundary-ladder | (-2048, -1024, 224) | (-2049, -528, 0) | 544 | 623 | open | YES |
| 17 | C-boundary-ladder | (-1152, -1024, 224) | (-2050, -672, 0) | 990 | 622 | open |  |
| 18 | C-boundary-ladder | (-896, -896, 224) | (-2304, -128, -64) | 1629 | 368 | open |  |
| 19 | D-long-sightline | (-2688, -512, 224) | (-1152, -256, -64) | 1584 | 1520 | open |  |
| 20 | D-long-sightline | (-1024, -640, -4) | (-2560, 0, 176) | 1674 | 112 | 1648 |  |
| 21 | D-long-sightline | (-2688, -512, 224) | (-1920, 896, 224) | 1604 | 752 | open |  |
| 22 | D-long-sightline | (-1792, 768, 224) | (-2688, -896, 224) | 1890 | open | 880 |  |
| 23 | D-long-sightline | (-2560, -1024, 224) | (-1024, -704, -4) | 1585 | 1648 | open |  |
| 24 | D-long-sightline | (-2528, 608, 224) | (-896, -384, 224) | 1910 | open | 72 | YES |

Human-check subset (6) by rule, not by eye: the 2 category-A pairs with the smallest victim
west-blocker (deepest shade), the category-B pair with the smallest attacker west-blocker, the
category-C pairs with the smallest and largest victim west-blocker (boundary extremes), and the
longest category-D sightline. Result: pairs 1, 4, 9, 15, 16, 24.

DECIDED 2026-12-05 (judge, verbatim): "E33 probe pairs PINNED 2026-12-05 (judge): 24 pairs + human
subset {1,4,9,15,16,24} as in PR #310, geometry-only selection, positions immutable. Category
labels subject to pinned verification pass after route-(a) derivation: A/B/C confirmed by
bottom/top/mid quartile bands of derived standable-grid distribution (3x3 average), fill by
deterministic re-run if a category keeps < 4 of 6, human subset re-derived by rule, Karim shots
on final subset. No floor-height quota; verification report includes per-category victim-z
distribution. Probe heights source-verified: eye feet+53 standing, +30 ducked; probes
standing-only by pinned scope."

#### Pinned verification pass (runs only after route-(a) derivation; not before)

1. Compute the derived reference light value (3x3 small-area average, per the sampling
   definition above) at every victim probe AND at every point of the script's standable grid.
2. Category bands come from the grid distribution: A confirms in the bottom quartile, B in the
   top quartile, C in the middle band. D is distance-only and exempt.
3. Fill rule: if a category keeps fewer than 4 of 6 confirmed pairs, top up by re-running the same
   deterministic script with the geometric condition replaced by the measured-band condition
   (same sha256 ordering, distinct victims). Confirmed pairs never move.
4. Human subset: re-derived by the same rule if membership changes. Karim's 6 shots use the FINAL
   subset only.
5. No floor-height quota. The verification report must include the per-category victim-z
   distribution so a real hole is visible before sampling.

Scope (pinned): probes are standing-only. Eye height is feet+53 standing (feet+30 ducked, not
probed). Positions of the 24 pairs are immutable from here.

## Karim's standing default: source-faithful on product-feel edges (2026-12-05)

DECIDED 2026-12-05 (Karim, WhatsApp, verbatim): "Stay compliant with how 1.6 does it."

Meaning as relayed by Main (not Karim's own elaboration): where a ruling has a product-feel
edge, the source-faithful behavior is the default, and Karim's word is the tiebreaker going
forward. Karim's words were a reply in the thread where the 1.187 freeze-time team-switcher
sit-out had been surfaced to him as an FYI with override welcome. Effect on that item: row
1.187 closure stands as final, with no override (the switcher sits out the round per source).
Scope: this is a tiebreaker for judging fidelity rulings, not a waiver of the judge's evidence
rules or of the labels used here ([R] vs rig-verified vs [U]).

### E33 probe hull check (2026-12-05, implementer's throwaway test, nothing committed)

The victim torso probe at feet+36 sits inside the sim's stomach box (hull centre): traceShot from
eye feet+53 returns 'stomach' at yaw 0/45/90/200, and the 3x3 light grid (8u spacing) lies on the
stomach edges. The ducked hull centre is feet+18 and a side shot can clip the arm box first, which
supports the pinned standing-only scope. Caveat: the sim's hitboxes are [U] anatomical splits, not
the model's real hitboxes, so this confirms the replica hull only, not the reference binary. The
probe point stays as drafted in the sampling definition (the "to confirm against the hull" note
is now answered for the replica).

## Rig probe candidates from the knife second-read (2026-12-05, queued, NOT measured)

Source: implementer's knife second-read (#320). Both are engine-side, so they need a binary
measurement on the rig. Queued pending rig bandwidth. Nothing here is verified; the replica is
not to change for either until a probe lands.

1. Backstab cone vs victim pitch. CORRECTS an earlier note that called the normalization
   difference "boundary-only": the backstab dot uses the victim's v_forward.Make2D() from
   pev->angles, whose length is cos(pitch), and the victim's pitch is cleared on death. The
   stock engine is BELIEVED to scale pitch by 1/3 (unverified). Probe: victim pitch 0 and +/-89,
   stab from 25-35 degrees off the back, record hit vs miss of the backstab bonus.
2. Hull-only hits (the line trace missed, the hull trace hit). Probably return no studio hitgroup
   in the engine, so generic damage with no head x4. The replica returns the inflated box's
   group. INFERRED, unmeasured. Probe needed before any replica change.

## Scope rule: guns the map does not offer are out of scope (2026-12-05)

DECIDED 2026-12-05 (Karim, WhatsApp, repeated; reason recorded as Main relayed it): "Karim 12-05:
don't care about guns not in the map." Main's wording of his steer: guns not in aim_duztec are
out of scope.

Rule: every weapon row, second-read, rig probe, differential and port for a gun the map does not
offer is OUT OF SCOPE with that reason. Nothing off-map is to be second-read or probed.

In-scope guns (verified from the map's armoury_entity census, 32 entities: item 6 x20 = M4A1,
item 10 x12 = AWP; plus the default loadout the sim gives every player: knife and the team
sidearm, USP/glock per weapons.ts and the 1.16/1.107 rows):
M4A1, AWP, USP, glock, knife.

Open for confirmation (my inference, not Karim's words): that the default-loadout sidearms count
as "in the map". They exist in every round, so I treated them as in. If Karim means armoury-only,
the sidearm rows (1.16, 1.17, 1.107's pistol parts) would also go out of scope.

Row tagging: the implementer's 4414704 tagged the accuracy rows (1.108-1.117, 1.148-1.158). The
follow-up sweep (2026-12-05) tagged the rest: 1.170 (shotguns, fully off-map) and the mixed rows
1.147, 1.118, 1.119, 1.159, 1.201, 1.194, 1.26, 1.198, where only the off-map-gun parts are out
of scope. Rows left alone on purpose because they cover in-scope guns or no specific gun: 1.84,
1.122, 1.121, 1.107, 1.168, 1.169 (merged work stays; the 1.169 differential is not extended to
off-map guns). Existing PORTED/VERIFIED work stays as is; this changes what gets further work,
not what is already merged. Sidearms (USP/Glock-18) are in scope pending Karim's override
(Main's call, 2026-12-05).

### Probe candidate 1 (backstab cone vs victim pitch): MEASURED 2026-12-05

Measured on retail HLDS, 18 runs (relayed by Main): gate is cos(victim_pitch/3) x cos(yawDiff) >
0.80, no renormalization; boundary 22.9-23.0 degrees at pitch 89. The replica's normalized 2D
forward keeps the cone at 36.9 degrees, so it diverges; fix port in progress (combat lane).
Stab hit timing nextattack 1.1 confirmed. This resolves candidate 1 above; candidate 2
(hull-only hit hitgroup) is still unmeasured.

## E33 own bake (#336): judge rulings a priori (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "E33 own-bake (#336), judge-ruled a priori 2026-12-05: (1)
bake sun = horizontal, pitch 0 per the map entity; measured reference facts (floors no direct sun
avg 72, west walls 128, shadow floors ~7) fit only a horizontal sun. r3's 65-degree elevation
stays scoped to the real-time styling layer (Karim's standing r3 ruling); stair readability via
procedural step bands. (2) Freezing order confirmed: ambient/bounce/sun constants derived from
lighting-spec column A, frozen, and recorded in the ledger as exact numbers with derivation
BEFORE E33 reference probe values arrive; pass/fail runs against the frozen bake, no iteration
after results."

Consequences recorded here:
- Two sun models now coexist on purpose: the bake uses the horizontal reference sun (pitch 0);
  the real-time layer (parked by Karim's shadows-off lock) keeps the r3 65-degree styling sun.
- The frozen constants (ambient, bounce, sun) are NOT recorded yet. They go in this ADR as exact
  numbers with their derivation from docs/lighting-spec.md column A before any E33 reference
  probe value is derived or received. Until that entry exists, no probe values are to be read.
- Pass/fail runs once against the frozen bake. No retuning after results.

### E33 own bake (#336): frozen constants (2026-12-05, recorded BEFORE any E33 reference probe value)

Recorded as given by the client-features lane via Main. Per the judge's ordering, these are
frozen as of this entry; no E33 reference probe value had been derived or received when it was
written. Pass/fail runs against exactly these numbers; no retuning after results.

| Constant | Value | Derivation (docs/lighting-spec.md column A, luxel-weighted averages 0-255) |
|---|---|---|
| AMBIENT_SIDE_UP | 72 | floors (+z) average 72.3, rounded, ALONE: floors are the surface class the E33 victim probes stand on and the largest luxel class (corrected 2026-12-05, see note) |
| AMBIENT_DOWN | 95 | down-facing (-z) average 95.2 |
| LIT_PEAK | 230 | brightest west-wall luxel 230 |
| SUN_DIRECT | 158 | LIT_PEAK - AMBIENT_SIDE_UP, so an unoccluded -x luxel reads the peak |
| Sun direction (toward the sun) | (-1, 0, 0) | light travels +x, pitch 0 (light_environment, judge ruling above) |

Derivation correction (2026-12-05, same day, values unchanged): the first wording said 72 was the
rounded mean of the side orientations (+z 72.3, +y 74.6, -y 75.7, +x 68.8). That mean is 72.85,
which rounds to 73, so the wording was wrong. The lane corrected it: 72 is pinned by the floor
value 72.3 (+z) alone. The frozen values stand: AMBIENT_SIDE_UP 72, SUN_DIRECT 158 (230 - 72).

Known limits (stated up front): a flat ambient does not model the reference's 7 in deep floor
shade or the 101 floor maximum near lit walls. If E33 shows that matters, it is a recorded FAIL
or accepted-as-unknown, not a retune.

## E33 route (a) derivation: judge sign-off (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "E33 route (a) derivation SIGNED OFF by the judge 2026-12-05:
R_LightPoint model (down-trace, first face, luxel mean RGB), 318 keys (294 bare grid + 24 pair),
3x3 at 8u per the pinned sampling definition, numbers-only handling compliant. Sampler validated
a priori vs 12-03 published aggregates (floors/shadow-floor/peak exact, rest within 1.2/128).
West-blocker proxy categories overlap in derived values (A 63.6-86.7, B 68.8-98.3 vs bare median
85.2): pinned 5-step verification pass now runs; fill rule expected to fire; final human subset
returns to the judge before the (b) screenshot ask. Threshold 4 will need fine along-line
sampling when exercised; this file is NOT threshold-4 coverage."

Consequences recorded here:
- The pinned verification pass (5 steps, above) now runs. The judge expects the fill rule to fire
  because the west-blocker geometry proxy does not separate the categories in derived values.
- The pair positions already pinned stay immutable; only the fill rule can add pairs, and
  confirmed pairs never move.
- The FINAL human subset goes back to the judge BEFORE the (b) screenshot ask to Karim. No
  shots are requested before that.
- The derived-values file covers 318 points (294 standable-grid keys + 24 pair keys) and is
  NOT coverage for threshold 4, which needs fine along-line sampling when it is exercised.
- The derivation is signed off after the frozen bake constants entry (df7179a / c386937), so
  those constants stay frozen: the bake was frozen before these values were visible.

## E33 verification pass: ACCEPTED by the judge (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "E33 verification pass ACCEPTED by the judge 2026-12-05.
Pinned tie rule: quartile boundaries inclusive for extreme bands (>= q3 top, <= q1 bottom), mid
band strictly interior. Final pair set 22 (A6 B6 C4 D6): A confirmed 1,2 + 4 fills; B confirmed
7 (tie at q3, inclusive), 11, 12 + 3 fills; C confirmed 14, 15, 17, 18 (13, 16 read top-band at
exactly q3, dropped); D unchanged. Unconfirmed pairs leave the set. Human subset FINAL {1, 2, 7,
15, 17, 24} by the pinned geometric rule (B tie 7-vs-11 at wb 112 broken by deterministic script
order); subset rule stays geometric because a light-derived pick would be circular against the
derivation it validates. Proxy-loses rule reaffirmed for the (b) captures. B victim-z all 224
accepted (no-quota ruling). Recorded observation: grid min 10.1 vs deepest pair victim 63.6;
near-dark shade outside the probe set; read (b) captures with this in mind."

Recorded facts (from the judge's text; the pass's full per-pair table is not in this repo):
- Final set: 22 pairs (A 6, B 6, C 4, D 6). The 24-pair pin is superseded by this set: pairs that
  did not confirm left the set; confirmed pairs did not move; fills came from the same
  deterministic script with the measured-band condition.
- Human subset FINAL: {1, 2, 7, 15, 17, 24}. This replaces the earlier {1, 4, 9, 15, 16, 24}.
  Pairs 4, 9 and 16 are no longer in the human subset. By the judge's text, 4 (A) and 9 (B) were
  not among the confirmed pairs (A confirmed 1 and 2, B confirmed 7, 11, 12) and 16 was not
  confirmed in C, so all three left the set.
- Tie rule (pinned): inclusive extreme bands (>= q3 top, <= q1 bottom); mid band strictly interior.
- The (b) screenshot ask to Karim uses the FINAL subset only, once the judge releases it.
- Limits (recorded observation): the grid minimum is 10.1 while the deepest pair victim is 63.6,
  so near-dark shade lies outside the probe set. Read the (b) captures with that in mind.
- The proxy-loses rule stands: if a human capture disagrees with the derived proxy on any of the
  6, the test waits on human captures for all pairs.

### E33 final pair list: single source of truth

The final 22-pair list (coordinates, origin pinned-or-fill, human-subset flags, fill rule) is
docs/e33-final-pairs.md (commit ab63732). It supersedes the 24-pair coordinate table in the
"E33 probe pairs" entry above, which stays as history for the pinned selection of PR #310. Pairs
3, 4, 5, 6, 8, 9, 10, 13 and 16 failed the verification pass and are not in the final set. The
final human subset is {1, 2, 7, 15, 17, 24}. Derived light values stay private and uncommitted.

## Weapon-select auto-close (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Weapon-select auto-close (2026-12-05, judge ruling, verbatim): Karim's AWP playtest bug resolved as stock behavior (wheel highlight + click-confirm swallow [U]) plus two replica divergences, both ported: missing auto-close and missing highlight-clear-on-respawn. fastSwitch default OFF = stock [R cs16-client ammo.cpp:281]. Auto-close value INFERRED 3 s, pinned band 2-5 s (below ~1.5 s unreadable, above ~5 s obstructive; band is perceptually equivalent); exact stock value unverifiable from available sources (client.dll closed; ReGameDLL server-side; cs16-client uses a divergent 3-frame highlight, ammo.cpp:399/hud_redraw.cpp:47). Re-pin to [R-empirical] on any stock-client timing of the close."

Recorded as coverage row 1.206. The 3 s value is INFERRED, not source-read.

## Weapon-select fastSwitch default: Karim deviation (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim, recording Karim's WhatsApp call): "Weapon-select fastSwitch (2026-12-05): KARIM DEVIATION - fastSwitch defaults ON (his product call, WhatsApp Dec 5: 'yes fast switch should be default on'), overriding the stock hud_fastswitch default of 0 [R cs16-client ammo.cpp:281]. Class: user-approved product deviation; number keys switch instantly with no confirm click. Scope note: covers the slot-key path only; the wheel highlight + click-confirm remains stock, so the auto-close timeout (INFERRED 3 s, band 2-5) and respawn highlight clear ports are still required. The client setting must default ON for new/cleared profiles; an explicit user toggle to OFF stays honored."

Note: this is a deliberate departure from stock and supersedes the "fastSwitch default OFF = stock" wording in the auto-close ruling above for the default value only. It sits under Karim's standing source-faithful default as a user-approved exception he made explicitly. Row 1.206.

## Label convention: three tiers (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Label convention ruled 2026-12-05: three tiers. [R] source-read
(traced, ported, no executable check) - never VERIFIED. TESTED source-formula (executable tests vs
source-derived oracle; e.g. E2 differential, 1.86 recomputation) - still not VERIFIED. VERIFIED
reserved for measurement against live reference behavior (rig, in-engine, or human capture like
E33(b)). Row 1.145 (bot hunt draw/give-up/safe-time/aim-offset/acquire-penalty/hearing) recorded
[R] source-read; upgrade path is tier-2 executable tests of the ported parameters. 'VERIFIED
against source' is retired as a phrase; it conflated tiers 1 and 3."

Applied 2026-12-05: "re-verified against source" (row 1.147) became "re-read against source ([R]
tier 1)"; "Mechanism source-verified" (row 1.45 note) became "source-read [R]"; row 1.145
reworded to tier 1 with the tier-2 upgrade path. Left as written on purpose: the judge's own
verbatim rulings that contain the word "source-verified" (row 1.86 addendum, the glock burst shots
counter) and "not source-verified" in a [U] note, because verbatim judge text is not edited.
Status cells that start with VERIFIED were not re-audited here for whether the evidence is a live
measurement; that audit is a separate pass and is NOT done.

## VERIFIED audit applied (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "VERIFIED audit ruled 2026-12-05: standing rule - VERIFIED stands only with a measurement pointer that resolves in run records; unresolved or unnamed pointers downgrade (tier 2 if pinned, else tier 1). New bucket VERIFIED (data-identity) for static-data equivalence measured against the reference artifact (1.105; 1.44 pending coordinate diff). Kept tier 3: Group A as scoped, 1.1-1.6/1.80/1.32 (named capture sets, pending pointer resolution), 1.7 (f1547), 1.142 (12-04 oracle), 1.16 core parts, 1.62 zoom chain. Downgraded pending evidence: 1.18, 1.21, 1.23, 1.40, 1.49-elimination (no measurement named). Provenance checks attached: 1.201 fixtures, awp-harness pins, all Group-B named sets."

Applied by the ledger writer. Limit of the pointer check: the repo holds no raw rig run records, only the
oracle fixtures under packages/sim/test/fixtures/oracle and values quoted in test headers. "Resolves" below
means resolves to a repo artifact; the run-level date or session is not recorded in the repo.

- Downgraded to TESTED tier 2 (pins exist): 1.18, 1.21, 1.23, 1.40, 1.49 (elimination), plus 1.80 and 1.32
  (their "cycle-2 cores" and "2g set" pointers name no resolvable capture).
- 1.16 split: VERIFIED for damage, accuracy, rate; Glock reload is [R] plus test pin.
- 1.1-1.5 resolve to oracle fixtures (accel, decel, duckwalk, airstrafe, jumpduck, stepup). 1.6 resolves by an
  INFERRED mapping to the vz traces of airstrafe and jumpduck.
- 1.105 is VERIFIED (data-identity). 1.44 is VERIFIED (data-identity) for spawn ORIGINS only (38 of 38 identical,
  dump vs derived spawn arrays); angles stay [R](data) (all 0 0 0, no second copy); spawn assignment is by
  classname, labels are descriptive. Provenance of arena-entities-full.json: commit ec543ef 2026-12-02,
  tools/map-import/parse.py reading entity lump 0 of the private BSP. The BSP was not available, so the lump was
  not re-read.
- 1.201: the tap-pair captures are live oracle captures per tests (#253); provenance confirmed by Main (raw CSV pairs on the rig, session chat-01M91MVJZX5CBC5DAP30PGNY6N). The files are on origin/test/oracle-weapon-times, not yet on main.
- 1.62: zoom chain points at 1.83; the scoped movement penalty is a source constant, not measured.

## VERIFIED audit: provenance resolution (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Ruling 2026-12-05 (provenance resolution): 1.21 stays tier 2 - cited sessions awp1-awp7 unconfirmable, citation without artifact is assertion. 1.23 VERIFIED tier 3 - contemporaneous value-bearing session record survives (issue #3 comment 7375483493); values copied into ledger row. 1.201 VERIFIED tier 3 confirmed (PR #253 fixtures, session chat-01M91MVJZX5CBC5DAP30PGNY6N); covers 1.142. 1.16-core, 1.80, 1.32 downgrade to tier 2 - named capture sets resolve to no record; re-upgrade via fresh rig capture committed as fixtures. New standing rule: VERIFIED citations must resolve to a durable artifact (committed fixture > quoted-values tracker record); bare session names downgrade on audit."

Applied: 1.21 tier 2 (pointer wording updated); 1.23 back to VERIFIED with the issue #3 values copied into the row
(I fetched the comment and confirmed the values); 1.16 core parts, 1.80 and 1.32 at TESTED tier 2; 1.201 note carries
the confirmation. Note: the 1.16 core parts moved from VERIFIED to tier 2, which supersedes the 1.16 split in the earlier entry.

## Row 1.44 revised (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Ruling 2026-12-05 (1.44 revised): origin comparison was circular (dump vs own derivative); [R](data) stands for origins and angles. Upgrade requires independent second-source extraction of the reference entity lump (code path other than parse.py/ec543ef), origins AND angles, 38/38 exact. First resolve whether arena.bsp is the reference map file; if not, the reference BSP is required. All-zero angles must be explained: extraction bug (spawn-facing divergence, fix from reference then verify) or genuine reference zeros."

Applied: row 1.44 is [R](data). This supersedes the origins-only VERIFIED (data-identity) wording in the
earlier VERIFIED-audit entry. 1.105 stays VERIFIED (data-identity); the bucket now has one row.

## Row 1.201 provisional (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Ruling 2026-12-05 (1.201 provisional): tier 3 held PROVISIONAL pending commit of the 6 tap-pair CSVs as fixtures. Pass = files committed AND raw-capture character (jittered server traces per #253 pattern) AND rig mtimes in the 12-04 oracle window. Fail = glock semi 16, glock burst 51, famas burst 56/shape, deagle interval 23 downgrade to tier 2. 1.142 confirmed solid (fixtures loaded by weapon-oracle.test.ts)."

Applied: row 1.201 marked PROVISIONAL tier 3; this supersedes the earlier "confirmed" wording on that row. Row 1.142
is unchanged. The final label waits for the judge's inspection of the fixture PR.

## Row 1.44 final (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.44 VERIFIED (data-identity), origins AND angles, full row. Evidence: independent tokenizer parse of reference zip lump 0 (GameBanana 94361, MD5 per ADR 0003, BSP sha256 4e949f6f...c2fc), 38/38 spawns classname+origin+angles, 87/88 entities identical, sole diff worldspawn wad blanked (no gameplay effect). All-zero angles genuine reference data. Durable verification record required before label lands; row cites it. Spawn-facing semantics stay with 1.123. arena.bsp byte-identity check tracked under map-geometry lineage (1.105), does not gate 1.44."

Applied: row 1.44 is VERIFIED (data-identity) and cites docs/fidelity/spawn-data-verification.md (8f6b66f). This
supersedes the "1.44 revised" entry above. The data-identity bucket holds 1.105 and 1.44.

## Row 1.201 confirmed (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.201 VERIFIED tier 3 CONFIRMED 2026-12-05: provisional hold released after direct fixture inspection (#364). All 6 tap-pair CSV pairs present, raw-capture character verified against #253 pattern (jitter, noise, 26-col format), behavioral content matches claimed gates (deagle pair 23-24, glock semi 16, glock/famas burst triples), fixtures referenced by name in weapon-timing-source/glock-burst/famas-burst tests. Nit: test comments misattribute fixtures to #253, actual PR #364."

Applied after #364 merged (30e1b96): the PROVISIONAL marking is removed from row 1.201 and the four labels are tier 3.
This supersedes the "1.201 provisional" entry above.

## Knife hull probe rulings (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Knife hull probe ruled 2026-12-05 (#365 fixtures, tier 3): (1) hull-fallback hits pay generic x1 only - 14-file up-aim band all 15.0; sim fix approved (meleeHullTrace drops hitgroup assignment); backstab angle multiplier unaffected. (2) starts-overlapping hull (frac>=1, pHit set) is a MISS - ported quirk, sim replicates the whiff per compliance rule. (3) hitgroup multipliers confirmed on knife line hits only (stomach 15x1.25=18). (4) FTRACE_KNIFE grazing divergence documented, not replicated - grazing band excluded from byte-exact verdicts (non-reproducible in the original); hull-band damage verdicts are the pins. (5) melee rows restored to fixture-backed VERIFIED; backstab boundary pinned at y36.8/36.9 and c22.9/c23 (195 vs 65), stab base 65 fixture-confirmed."

Applied after #365 merged (5110d7a): rows 1.166 and 1.29 are VERIFIED (tier 3) with "fix in flight" notes for items 1 and 2
until the implementer's PR merges. Item 4 is documented, not replicated. I relayed the ruling and did not re-derive it from
the fixtures.

## Ledger integrity: stray pipes in row notes (2026-12-05)

The tally parser splits rows on "|". Thirteen rows had literal pipes in their notes (logical or, absolute-value bars, a
code quote), which split the row into extra cells: 1.107, 1.10, 1.76, 1.26, 1.84, 1.86, 1.51, 1.120, 1.162, 1.172, 1.175,
1.195, 1.196. Only 1.86 was misbucketed (its [R] status was read from a notes fragment and counted as REPLICA PORTED, now
[R] source-read). The pipes in the notes are now the broken bar character so the rows keep one notes cell. Net tally
movement: REPLICA PORTED 67 -> 66, [R] source-read 29 -> 30. Rule for ledger writers: no literal "|" inside a row.

## HITBOX_SET calibration (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "HITBOX_SET calibration RULED 2026-12-05: direction (a) - calibrate from reference model (behavior/numbers, not art; model never committed). Probe must deliver full per-bone hitgroup box dims + idle pose envelope (min/max head-box z across frames) + pinned static pose convention (idle frame 0, standing and ducked). Post-calibration dims label VERIFIED (data-identity). Acceptance = the 10 parked melee pins (-15..-28 swing, -20/-42 stab) pass byte-exact; no loosening. Grazing-band exclusion per FTRACE_KNIFE ruling stands. All hitgroup calls provisional until this lands."

Applied: the provisional note is on the rows that depend on hitbox geometry: 1.94 (hit geometry [U]), 1.32 (hitgroup
multipliers), 1.17 (arms fold into the chest group), 1.166 and 1.29 (melee hitgroups). Statuses are unchanged. Rows whose
rig numbers were measured at a fixed aim by hitgroup outcome (1.33, 1.35, 1.106, 1.119) were not edited; their measured
values stand, but which box a ray hits in the replica depends on the same placeholder dims.

Follow-up 2026-12-05 (judge via Main): rows 1.33, 1.35, 1.106 and 1.119 carry a HITBOX_SET dependency note, statuses
unchanged, so the post-calibration re-check is visible on each.

Row 1.88 (2026-12-05, judge via Main): the VERIFIED audit confirmed tier 3 (rig, the binary overrides the source read).
The stale "REPLICA PORTED, independent verification pending" wording was dropped from the status cell. Bucket move:
REPLICA PORTED -> VERIFIED.

## Melee pins landed, pointer sweep (2026-12-05)

Row 1.166: fixture pins landed in #367 (af794fc), 29 live and 10 parked. Both sim fixes merged in #367, so the "fix in
flight" markings are removed from 1.166 and 1.29. Reviewer caveats recorded on the row: the generic-x1 fix is pinned
red-first by a unit test and not by fixtures (only stab n50/n60 fixtures fail on old code); the skip-whole-body rule
is broader than the evidence.

Standing-rule sweep of bare "#N" citations: 1.39 legs-no-flinch now cites issue #32, which quotes the values (legs
punch 0, stomach flinch -3.874). 1.33 start-in-solid cites issue #71 correction comment 7393480139, with the values
already quoted in the row; the original #71 body measurement was invalidated by the orchestrator (target fell out of
the world) and the row already says so. The #68 sandbag chain (32>31>15>14) is quoted in issue #68.

## Sweep cluster 4 (2026-12-05, relayed by Main)

Row 1.133: the unstick open is closed by source read, with the port in PR #379, in review and not merged when recorded.
Update the row when it merges. Row 1.134: no source-readable opens left, all remaining opens are rig-blocked probe
candidates. Statuses unchanged on both rows.

## Sweep cluster 5 (2026-12-05, relayed by Main)

Row 1.160: stale "independent verification pending" wording dropped (rig-VERIFIED with exact floats and replay pins);
bucket move REPLICA PORTED -> VERIFIED. Row 1.171: no change (Karim-ruled DEVIATION, pinned). Row 1.175: source-read
facts and the humans-only reasoning recorded on the row; the upgrade of the [U] to recorded reasoning is the
implementer's recommendation, not yet a ruling, so the label is unchanged.

## Row 1.175 ruled (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.175 ruled 2026-12-05: humans-only filter ACCEPTED as recorded-reasoning [R] (accepted-model consequence). Source BalanceTeams has no bot/human filter (highest USERID moves, VIP excluded); under config-managed fillBots per-side pins, totals cannot diverge, only humans create real imbalance, and a moved bot is re-leveled by refill (no-op). Conditions recorded: pick order within humans stays highest-USERID/latest-joiner; equivalence depends on per-side bot pins - unpinned bots reopen the row. No code change."

Applied: humans-only movers on row 1.175 are labelled [R] source-read + accepted-model-consequence. The room-setting
[U] items are unchanged. Condition 1 (pick-order confirmation) is pending from the implementer.

## Sweep cluster 6 and 1.175 conditions (2026-12-05, relayed by Main)

Map-gun sweep converged. Row moves: 1.159 -> part VERIFIED (in scope M4A1 9 and AWP 146, USP/Glock/knife via 1.194, rest
off-map OOS); 1.147 -> VERIFIED in scope (stale "stand+move only" text superseded); 1.121 -> part VERIFIED (rig 12-04
occupied slot, described in the row without a named artifact); 1.142 -> VERIFIED, stale pending wording dropped.
1.27 source-CONFIRMED (held semi trigger, reload during the click lock), port still not VERIFIED. 1.168, 1.24, 1.26,
1.84, 1.120, 1.178-1.181: residuals recorded as rig-blocked or live-play probe candidates. 1.175 condition 1 confirmed by
the implementer (descending-id sort, cap trunc(diff/2)); both judge conditions are satisfied.

Judge 2026-12-05 (via Main): the conservative calls on 1.159 and 1.121 stand as part VERIFIED. 1.121 upgrade path: a
session record or re-run of the occupied-slot test from the measurement agent, then that part earns tier 3.

## HITBOX acceptance gate stands (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "HITBOX acceptance gate STANDS (2026-12-05): 34/39 not accepted. swing38: iterate per #386's measured stomach residual (extend stomach bottom to -6.8 rel z, evidence-based). Stab 24u band: first verify sim uses pinned idle1 frame-0 boxes not all-frames union; if already frame-0, label the band a systematic knife-line-path divergence (deterministic, distinct from the RNG graze exclusion) with 4 pins parked and a characterization probe queued. Stab whiffs are deterministic reference behavior - NOT eligible for the FTRACE_KNIFE grazing exclusion, which rests on non-reproducibility. No hand-tuning to targets."

Recorded on row 1.166. The calibration PR has not shipped. Hitbox rows keep their current labels until the gate passes
or the judge accepts the H2 outcome.

## AWP 1.21 restored, HITBOX_SET derivation accepted, 1.133 caveats (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.21 VERIFIED tier 3 restored 2026-12-05 (#385 fixtures, judge-inspected): 113@512 scoped, 114@24, bolt 146f, clip 10, reload +251f all fixture-demonstrated; zoom chain/rezoom via awprezoom-20261203 artifact (1.23); maxspeed 210/150 labeled [R] source constants; reload-unzooms-to-90 needs session-record citation else [R]; unscoped spread 0.081 stays [R]. HITBOX_SET derivation accepted (#386): dims VERIFIED (data-identity) via committed parser + record; pose pin idle1 frame 0 standing; ducked pose engine-side, rig probe queued; stomach 2.3u residual and right-arm envelope recorded open; acceptance gate = 10 parked melee pins byte-exact post-calibration."

Judge's verification notes: bolt 146f confirmed by clip drops at frames 299/445; reload input at 459/460, refill at 710 = exactly 251; 114@24u is formula-consistent (floor(115 x 0.99^0.047)), no conflict with the harness's 115 at distance 0. Pose-dependent verdicts stay gated on the 10 parked melee pins passing byte-exact post-calibration.

Applied after #385 (09d33c8) and #386 (b2fdc9a) merged: row 1.21 is VERIFIED tier 3 and cites the committed fixtures;
row 1.94 carries the derivation note and keeps its status. Row 1.133: #379 merged (1952499a), two reviewer caveats
recorded (world-first overlap gate; up to about 5 frames of MINTIME delay on the first flail), status unchanged.
1.23 and 1.83 were cross-checked below.

## Measurement rig rebuilt and validated (2026-12-05)

Relayed by Main, from the successor agent: the rig was rebuilt per rig/harness-recipe. It was validated by reproducing the
committed zoomfire and zoomreload out-CSVs in every column except absolute time. The reference map is GameBanana 94361
(aim_duztec_bbd06.zip, md5 82d3367a524a86ff01a9c204650784bf), which matches ADR 0003. It serves the rig, and the
predecessor's coordinates work unchanged. No row labels change. The map file is not committed.

## HITBOX calibration sequencing and named divergence labels (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "HITBOX calibration sequencing ruled 2026-12-05: commit frame-0 table + stomach z0 29.2 with 5 parked pins - 4 stabs under 'systematic knife-line-path divergence (deterministic whiff band)' (characterization probe queued, H2 confirmed, H1 refuted byte-identical frame-0), swing38 under 'union-envelope approximation divergence' (fix queued: per-bone rotated bone-space traces per #386 mechanism notes; no hand-tuning). Per-bone PR acceptance: 34/34 current passes hold + swing38 back to 18; if still failing, aim-blend residual and knife-path hypotheses reopen. Gate re-scoped: named-label parks with queued follow-ups count toward acceptance."

Two new named divergence labels, for use on the hitbox rows when the calibration PR ships:
- systematic knife-line-path divergence (deterministic whiff band): 4 stab pins parked. The characterization probe goes to the measurement queue.
- union-envelope approximation divergence: swing38 parked. The per-bone fix stays with the implementer.

Relayed by Main: the calibration PR comes from the implementer with the 5 labeled parks. No row labels change until it merges.

## #387, #388, #390 verdicts applied (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "#387 PASS (usp pair gap 15-16 fixture-backed, awp 146 and m3 88 re-confirmed). 1.32 VERIFIED tier 3 (#388: 132/33/41/24 at 40u, trunc-before-multiply demonstrated, arms [R]). 1.80 stays tier-2 quoted: ladder 33@40/26@256/26@512 with 256 off-model (expected 30) recorded open; denser ladder 64/128/384 + DUZ_TRACE queued; 40u and 512u both fit 0.79, suspect the 256 setup's effective distance. 1.21 full VERIFIED stands: reload-unzooms-to-90 evidenced by #390 tier-(b) record (raw fov logs requested, non-blocking); maxspeed 210 measured-supported, 150 stays [R]."

Relayed by Main: the judge confirmed 132 = 33 x 4, so truncate-before-multiply is demonstrated and the value is not 133. #390 README row numbers were cross-checked against its own independent CSV measurement.

Applied after #387 (5a78e6d), #388 (7ffe63f) and #390 (27e3a25) merged: row 1.32 is VERIFIED tier 3 for the usp hitgroup multipliers (hitbox geometry stays gated, see row 1.94); row 1.80 stays tier 2 with the 256u anomaly recorded open; row 1.201 cites #387 for the usp pin; row 1.21 reload-unzooms-to-90 cites #390.

## 1.80 range falloff part-VERIFIED (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.80 part-VERIFIED tier 3 (#395 ladder, judge-inspected): falloff mechanism VERIFIED - int(base x rangeMod^(traveled/500)), trunc at range step pre-multiplier, traveled-distance basis; USP rangeMod 0.79 measured (8 points); dual base 34/USP_DAMAGE_SIL 30 explains the 256u anomaly. Other guns' rangeMods stay tier-2 until laddered. /500 replaces any /512 doc or sim constant. Conditions: commit raw trace logs; queue deterministic silencer-state probe; standing rule - harness sets m_iWeaponState explicitly per capture. #390: fov.log files still absent from main (c67c25b), push for real."

Relayed by Main: the judge re-derived the fit independently (all 8 points exact; base 34 on six rows, 30 silenced on the 64/128/512 rows). The missing .fov.log and .trace.log files were caused by the repo .gitignore ignoring *.log. The fix is #397, which commits all 10 as .txt (judge inspecting, not merged at this entry). The raw-log conditions on 1.80 and 1.21 stay open until it merges.

Applied after #395 merged (cea9721): row 1.80 is part VERIFIED. Checked by me: sim damage.ts already uses traveled/500. No /512 falloff constant found in sim code or docs.

## #397 raw trace logs committed, 1.80 and 1.21 conditions closed (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "#397 merged-approved 2026-12-05: 10 raw trace files committed as .txt (gitignore *.log root cause). 1.80 and 1.21 evidence upgraded to committed-fixture tier: 8 DUZBULLET ladder traces match usp-ladder.md verbatim; AWP fov traces carry 90/40 sequences + maxspeed 210/150 measured lines. 1.21's 150-zoomed maxspeed note closed."

Applied after #397 merged (4cdd6a3): the raw-log conditions on rows 1.80 and 1.21 are closed. Checked by me: 10 .txt files present (8 usp-ladder trace, 2 awp fov). The fov files show 90/40 sequences with maxspeed 210 and 150. The silencer-state probe and the harness m_iWeaponState rule on 1.80 stay open. Statuses unchanged.

## Bot-guard re-baseline ruled conditional (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Bot-guard re-baseline CONDITIONAL 2026-12-05: no re-baseline before a causal-isolation probe (sim-only: pinned victim, skill-0.6 bot, 256/512/1024u, placeholder vs calibrated boxes; hit-rate ratio must track box frontal-area ratio). Tracks -> re-baseline approved with documented cause, 12-04 precedent. Diverges -> investigate first. Body-jam inherits pacing's verdict (hitboxes cannot move hulls; downstream crowding chain); confirm #400 touches no hull/motion code. Seed-3 outlier: re-pin tail tripwire from independent budget, never swallow via mean bound. Kill trend 72->35->19 is a correction toward real geometry - record that framing."

Relayed by Main: the implementer is running the probe. #400 stays open with its two red suites until the probe resolves. Recorded framing: the kill trend 72 to 35 to 19 is a correction toward real geometry. No row labels change, and no coverage row is edited by this entry.

## Bot-guard re-baseline approved (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Bot-guard re-baseline APPROVED 2026-12-05: probe showed no hidden bug (frontal fixed-geometry lethality unchanged, boxes not misplaced, dims-only diff); roam kill drop 35->19 attributed to engagement-composition effects of calibrated real geometry, leading channel rear leg-volume (0.62, small n, recorded as unproven). Guards re-measured on #400 geometry with probe numbers in comments; seed-3 tail re-pinned via independent budget; body-jam inherits and re-pins same runs. One more geometry re-baseline expected when per-bone lands, then geometry-driven re-baselines end. Instrumented roam logging recommended as standing guard form."

Relayed by Main: the implementer is re-measuring and re-pinning. #400 merges once green, with the reviewer verdict pending in parallel. Labels: the rear leg-volume channel (0.62) is UNPROVEN (small n), an attribution and not a measurement of cause. One more geometry re-baseline is expected when the per-bone fix lands. No coverage row is edited by this entry.

## Seed-12 hold-pile deadlock ruled a bot product bug (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Seed-12 ruled 2026-12-05: real teammate hold-pile deadlock (bot product bug, not fidelity, no guard move). #400 lands first; seed 12 quarantined from the pooled catastrophic-jam guard (comment + fix-PR pointer, expiry = fix lands), assertion stays live for 59 seeds; statistical re-pin proceeds on the 59-seed pool. Fix owned by bots lane per judge spec: deterministic 2-bot red test on seed-12 geometry, deterministic id-tiebreak yield, no RNG, bound justified from anti-pile constants, acceptance includes unchanged pooled jam distribution."

Relayed by Main: the implementer is quarantining seed 12 and re-pinning on the 59-seed pool, and the bots lane has the fix spec. #400 goes back to review after. This is a bot product bug and not a fidelity item, so no coverage row is edited and no guard moves. The quarantine expires when the fix lands.

## Seed-12 root cause and approved fix (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "Seed-12 root cause (instrumented): teammate overlap freeze (1.133, source-ported, untouched) + PM_CheckStuck flail escape requires jump/duck/attack input bots never give; causal confirmation via forced jump. Fix approved: lower-id bot presses jump on jam-detect (30 ticks) + teammate overlap; deterministic id-tiebreak; touching-only jams untouched. Red test 5s bound vs 2445-tick freeze. Lands after #400; seed-12 guard quarantine expires on green repro. ADR/row wording: fix targets the flail-escape affordance, not anti-pile. Review gate: 60-seed with/without distribution shows only overlap escapes change."

Relayed by Main: this supersedes the judge's earlier anti-pile hypothesis in the seed-12 ruling above, which stays as recorded history. Row 1.133 stays as ported and is untouched. The fix is a bots-lane product change, not a fidelity change. Nothing here is fixed yet: the fix lands after #400, and the quarantine expires on a green repro.

## 1.80 divisor grounding corrected (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.80 divisor grounding corrected 2026-12-05: /500 is [R] source-verified (FireBullets3, cbase.cpp:1432, Q_pow(flRangeModifier, flCurrentDistance/500)) - not capture-derived. Ladder/AWP/wall-chain captures are consistent but non-discriminating (int absorbs 480-520). No standalone long-ladder task; one max-range point folded opportunistically into future ladders. #406 approved pending one comment fix (source citation replaces capture citations)."

Relayed by Main: row 1.80 evidence chain is divisor 500 = [R] source; form, rangeMod 0.79, trunc-at-range-step and dual base 34/30 = VERIFIED tier 3 (ladder and hitgroup captures). This corrects the earlier 1.80 entry, which presented /500 as measured. Status stays part VERIFIED. #406 merge hash not yet received at this entry.

## HITBOX calibration shipped (2026-12-05)

Relayed by Main: #400 merged (6441987383, hitbox calibration, bot-guard re-baseline, seed-12 quarantine), with #406 (a3372b02, USP ladder replay and divisor source anchor). Judge gate passed per the re-scoped acceptance: 8 swing pins byte-exact plus 5 labeled parks with queued follow-ups. This closes the sequencing, bot-guard approval and seed-12 quarantine entries above.

Applied to the ledger: row 1.94 is part VERIFIED. Dims for head, chest, stomach (x, y, top), legs and left arm are VERIFIED (data-identity) from the derivation record; the stomach z0 29.2 is interim; the right arm is provisional; the ducked pose is uncalibrated; hulls are [R]. Row 1.166 carries the two named parks (knife-line-path: stabn20, stabn42, stabn50, stabn60; union-envelope approximation: swing38) with their follow-ups. Rows 1.29 and 1.32 carry the shipped note. Rows 1.33, 1.35, 1.106 and 1.119 carry the dependency note: calibration landed, no re-check run by the ledger writer, statuses unchanged.

Still open: per-bone bone-space tracing (implementer PR), the stab characterization probe (measurement queue), the right-arm rig graze capture, the ducked-pose rig probe, one more bot-guard geometry re-baseline when per-bone lands, and the seed-12 fix (bots lane, quarantine expires on its green repro).

## 1.94 part VERIFIED confirmed, post-calibration replay dispatched (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.94 part VERIFIED confirmed 2026-12-05 (data-identity validated parts; stomach z0 interim; right arm provisional; ducked uncalibrated; hulls [R]). Post-calibration replay of 1.33/1.35/1.106/1.119 dispatched with outcome rule: pass = label keeps; fail = do not revert calibration, characterize (union-approximation artifact vs real divergence) and re-open the geometry-dependent part until per-bone or characterization. These re-checks are part of the calibration acceptance surface."

Relayed by Main: the judge confirmed the part VERIFIED scoping on row 1.94 as applied in #408 (915a1cd). The replay of rows 1.33, 1.35, 1.106 and 1.119 is dispatched and has no result yet. Those rows keep the dependency note from #408 and their statuses until the replay reports. Pass keeps the label. Fail does not revert the calibration: the failure is characterized as a union-approximation artifact or a real divergence, and the geometry-dependent part is re-opened until per-bone or characterization.

## Seed-12 fix landed, quarantine removed (2026-12-05)

Relayed by Main: #411 merged (33c8330), the seed-12 hold-pile fix per the judge's spec, reviewer-verified. The lower-id bot presses jump on jam-detect plus teammate overlap, deterministic. The seed-12 quarantine is removed on main and seed 12 is green in the 60-seed pooled run. Row 1.133 is untouched. This closes the two seed-12 entries above. It is a bots-lane product fix, not a fidelity change, so no coverage row is edited. Not checked by the ledger writer: the 60-seed run itself and the with/without distribution gate.

## 1.102 round-end dwell under adjudication (2026-12-05)

DECIDED 2026-12-05 (judge, relayed by Main, summarized not verbatim): the ReGameDLL dwell is source-verified 5.0 for both flavors (gamerules.h:46 ROUND_BEGIN_DELAY = 5.0f; game.cpp:123 mp_round_restart_delay default 5), and the rig 5.017 is consistent. The retail value is open: the old 3.0 captures are possibly restart-flavored (the restart capture measured 3.017). A retail-DLL natural-elimination probe is queued. If retail = 5, row 1.102 is VERIFIED 5.0 and the sim moves to 5.0. If retail = 3, Karim gets an escalation with the judge recommendation of 3s. The sim holds 3.0 in the interim.

Applied: row 1.102 status is OPEN, under adjudication, and the earlier VERIFIED (dwell 3.0s) label is withdrawn pending the probe. Tally effect: VERIFIED 41 to 40, OPEN plus one. Not checked by the ledger writer: the cited source lines and the rig numbers.

## 1.102 ruling, verbatim (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim; replaces the summary in the entry above, which is kept as history): "1.102 ruled 2026-12-05: ReGameDLL dwell source-verified 5.0 both flavors (gamerules.h:46 ROUND_BEGIN_DELAY=5.0f; game.cpp:123 mp_round_restart_delay default 5); rig 5.017 consistent. Retail value open: old 3.0 captures possibly restart-flavored (restart capture 3.017). Retail-DLL natural-elimination probe queued. Retail=5 -> 1.102 VERIFIED 5.0, sim moves to 5.0. Retail=3 -> Karim escalation (12-04 vs 12-05 conflict) with judge recommendation 3s. Sim holds 3.0 interim."

Relayed by Main: OPEN / under adjudication is the right status word, and the row holds that bucket until the probe returns. The only row change is the added "(12-04 vs 12-05 conflict)" wording.

## 1.102 update, 3.0s path identified (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.102 update 2026-12-05: ReGameDLL 3.0s path identified - join-induced game-commencing draw, Round_End->Round_Start 3.0s exactly, repeatable; gives the artifact hypothesis a mechanism. Retail probe (Metamod+AMXX fake clients, bounded, stop-on-refusal) decides. Fallback if probe fails/refused: dwell = ReGameDLL 5s (source + rig verified), Karim FYI-only with override offer. Elimination-dwell salvage carries the rebuilt-rig z caveat (capture stands; replay harness gap recorded)."

Relayed by Main. Row 1.102 stays OPEN, under adjudication. The mechanism is a hypothesis support, not a retail measurement, so no label moves.

## 1.102 round-flow fixtures committed (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "#415 approved 2026-12-05 (judge-verified): roundflow-natural dwell 5.0167s and roundflow restart control 3.0166s both confirmed from raw CSVs; 3x35 AK taps; natural keeps AK, restart strips. it.fails shape approved (known-red inventory: CT.health 57v65, respawn pos, loadout, ammo latch). 1.102 ReGameDLL-side evidence now committed-fixture tier; retail probe + ruled fallback remain the open path."

Applied after #415 merged (ee1b6d9): row 1.102 cites the fixtures. Status stays OPEN, under adjudication. Checked by me: the roundflow fixture files exist on main; I did not recompute the dwell values from the CSVs.

## 1.65 own sun bake implemented (2026-12-05)

Relayed by Main (picker lane outcome): #418 merged (7ab16c5, reviewer-approved head e626a2a). World lighting is baked from the frozen constants in packages/sim/src/lightbake.ts, with a horizontal sun and shadows off by default. The reviewer verified the constants are defined once and unchanged, and that no existing sim file was modified.

Applied: row 1.65 notes the implementation. Status stays OPEN, UNCHECKED, because the judge's match test (24 probe pairs, four a priori thresholds) has not been run and reference-side data is still unavailable (E33). The constant values are not copied into the ledger. Not checked by the ledger writer: the bake output or the diff of #418.

## 1.205 chooseAppearance win-check gate recorded (2026-12-05)

Relayed by Main: #419 merged (d77c01c), reviewer-approved and mutation-tested. winCheckEvent is set in chooseAppearance only when the player already joined (numSpawns > 0 or joinTried), the same predicate as teamChangeDenied and switchTeam. The merged tree passed sim shards 1-8, room 53 and tsc. The reviewer noted that rows 1.205 and 1.186 did not record the gate. Applied: a note on 1.205 with a cross-reference on 1.186. No label changes. Also relayed: #420 merged (verify_pairs.py on main), with the pick_rule duplicate-guard fix; the reviewer re-ran the real derived file and the human subset was identical (6 pairs). No coverage row cites it, so there is no row edit.

Correction to the 1.205 entry above (relayed by Main): #420 had not landed when that entry was written. Main first reported it merged, then corrected that, then confirmed it landed at 4483856 (push d77c01c to 4483856), with tools/e33/verify_pairs.py on main and the pick_rule duplicate guard. All picker PRs #418 to #423 are on main. The ledger writer confirmed the file exists on main.

## 1.102 ruled VERIFIED 5.0s (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.102 (2026-12-05, judge-ruled): round-end dwell VERIFIED 5.0s. Basis: ReGameDLL gamerules.h:46 ROUND_BEGIN_DELAY = 5.0f (both build flavors, all elimination win paths) + rig natural-elimination capture 5.0167s (#415 fixtures). Retail DLL probe attempted and failed inside its bound (fake-client round-end never fires; no measurement, no refusal; recipe parked in rig-recipe/RETAIL-METAMOD-NOTES.md via #426), so the ruled fallback applies. Sim ROUND_END_DWELL 3.0 -> 5.0. The old 3.0s retail dwell claim is retired as a game-commencing artifact (that path is 3.0s by measurement and stays 3.0). Karim notified FYI-only with override offer."

Relayed by Main: the sim change is delegated to the implementer, with the judge reviewing the PR. The Karim FYI goes in the 8pm rundown, and Main will confirm once it is sent. Applied: row 1.102 is VERIFIED 5.0s. The row states that no retail-DLL measurement backs the label, and that the sim constant stays 3.0 until the implementer PR merges. Not checked by the ledger writer: the source line and the #426 notes.

## 1.102 closed (2026-12-05)

Relayed by Main: #428 merged (cab272741018c2275f1241cff360b7ec68c02b10). Sim ROUND_END_DWELL_SECONDS is 5.0 on main, and docs/fidelity/round-flow.md is updated per the judge's wording. Judge: "That closes 1.102." Applied: row 1.102 notes the sim now matches. Checked by me: constants.ts on main. Karim's FYI went out in the 8 PM rundown (by Main), with no reply recorded.

## Post-calibration replay passed, root z corrected (2026-12-05)

Relayed by Main, from the implementer (main cab2727, after #400): the post-calibration replay of rows 1.33, 1.35, 1.106 and 1.119 passed on all four, with no fixture flips. Per the judge's rule (pass = label keeps), labels are unchanged: 1.33, 1.35 and 1.106 keep VERIFIED, and 1.119 keeps its part VERIFIED label. Suite counts are recorded on each row. Supporting suites green (relayed): hitbox-geometry 8/8, gunplay 19/19, group-a-source-118-159 66/66, shot-impacts 5/5, pen-distance-differential. No new evidence for the union-envelope or per-bone items. The ledger writer did not rerun any of these suites.

Also relayed: #432 (9e3c815) corrected docs/hitbox-calibration.md line 11, root Bip01 bind-pose z 38.19 versus idle1 frame 0 38.32. Row 1.94 points to it.

## Per-bone branch ruling, knife hull mechanism, standing rule (2026-12-05)

DECIDED 2026-12-05 (judge, CONDENSED by Main, not verbatim): "RULING (per-bone branch): armed-victim rig captures are binary ground truth; pin flips under idle1 per-bone are the sim evaluating rays against the wrong pose for victims the binary had in ref_aim_<weapon> - re-pinning oracle outcomes to idle1-per-bone output is rejected (oracle outcomes are the target; tolerances/pins never move to fit sim output). Branch per-bone-hitboxes is the integration branch, does NOT merge until: (1) every oracle pin green on main today green again under armed poses against the same captures (no re-capture, no re-pin; failures get named-divergence characterization, not parks); (2) melee 34 pins hold, knife hull-fallback fix retained, swing38 re-evaluated under ref_aim_knife (stays parked, blocked-on armed-pose); (3) bot guards re-baselined once after armed poses land, then geometry re-baselines end; (4) no tolerance loosening. Armed-pose transforms commissioned from the measurement lane (ref_aim_<weapon class> frame 0, standing, center aim cell, per victim weapon class)."

Judge mechanism note, VERIFIED per the judge (condensed by Main): "engine TraceHull runs the move hull against the victim's axis-aligned collision box (pev mins/maxs expanded by duck-hull half extents), NOT inflated hitboxes - the fix restored the 5 up-aimed swing 15 pins that the provisional rear-reaching right-arm union envelope had falsely carried as line hits."

STANDING RULE (judge, condensed by Main): "for future hitbox-adjacent capture work: per-bone is pose-exact; union envelopes were pose-tolerant; armed-victim captures require armed-pose transforms."

Applied: notes on rows 1.94, 1.166 and 1.29; statuses unchanged. Because the text is condensed, send the verbatim judge text if a verbatim record is wanted. The ledger writer cites no artifact for the hull mechanism note and did not check the branch.

Correction to the per-bone ruling entry above (relayed by Main): the knife hull fix is not on main. It lives on the unmerged integration branch per-bone-hitboxes (implementation ee55c12). The 5 up-aimed swing 15 pins it restores are in the melee fixtures already on main. The hull mechanism note stays judge-stated, and its main-line artifact lands when the integration branch merges. Row 1.166 now says so.

## Victim pose ruled ref_aim_onehanded, capture-harness rule (2026-12-05)

DECIDED 2026-12-05 (judge, CONDENSED by Main, not verbatim): (1) Victim pose in every committed two-entity oracle fixture is ref_aim_onehanded (ent 2 wid 16 = USP throughout; knife wid 29 is always the attacker). The implementer's swing38 knife-pose assumption was wrong; swing38's unreachability analysis re-runs under onehanded before any residual characterization. #437 stands (emitter validated). (2) Unrecorded-victim pins (wallpen-harness ledge-wall, statue96-m4/awp, sandbag, 1.169 reach/gate, victim-flinch, body-pen vertical chain) use ref_aim_onehanded as a LABELED ASSUMPTION: "victim pose assumed ref_aim_onehanded (victim weapon unrecorded; both stock sidearms share the class)". Pins still failing under onehanded with matching damage chains earn named-divergence characterization - pose first, mechanism second. (3) New capture-harness rule: future two-entity captures require ent 2 wid column; session notes naming hitgroup expectations must record the victim's held weapon. #437 (5818d7e) is on main as the armed-pose data source for row 1.94's per-bone item.

Applied: the label on rows 1.33, 1.119 and 1.169, the pose correction on 1.166 (supersedes the ref_aim_knife wording in the per-bone ruling entry above), and the ruling plus harness rule on 1.94. No statuses changed. The victim-flinch pin is not labeled because I could not tie it to a coverage row. Not checked by the ledger writer: the fixtures' wid columns.

Addendum to the victim pose entry above (relayed by Main, mapping from the implementer): the victim-flinch pins (packages/sim/test/victim-flinch.test.ts, issue #18, docs/fidelity/damage-victim-effects.md) map to rows 1.37 and 1.39, which now carry the ref_aim_onehanded labeled assumption. The two pins that flipped under idle1 per-bone are the 1.37 "USP stomach at 160u reads FLOAT damage 38.75" pin (the sim now catches legs) and the 1.39 "legs: no flinch" pin (the sim now catches no box on that ray). Row 1.38 (head flinch) is pure-rule and unaffected. Also relayed: #439 (bb5f89a) fixed pyc hygiene.

Correction to the addendum above: it was merged in #440 before the row edits applied (the row edit script failed on 1.39, which has no trailing pipe). The labels on rows 1.37 and 1.39 land in the PR that follows it.

## Facing reconstruction approved with four conditions; swing38 named divergence (2026-12-05)

DECIDED 2026-12-05 (judge, CONDENSED by Main, not verbatim): facing reconstruction approved for the ~18 unrecorded-victim pins (union-era yaw 180 was fitted to the union artifact, not capture data; facing is an unrecorded capture CONDITION; reconstruction from recorded outcomes is legitimate) under four conditions: (a) multi-constraint bar - the derived arrangement must reproduce hitgroup + finalDist + damage simultaneously; (b) consistency across the set - one coherent arrangement (e.g. spawn angles, check 1.44 byte-exact spawn data) or resistors go to named-divergence; (c) independent anchor per derived facing; (d) hg provenance per pin - damage-inferred hg flipping between damage-equal groups downgrades the pin to assert damage (provenance correction, not loosening); binary-logged hg is a hard constraint. swing38 named divergence recorded: "swing38: binary stomach 18 vs sim legs 11 under ref_aim_onehanded frame-0 center"; probe commissioned (frame sweep first). Melee 39/39 under poses (38 + parked swing38) accepted. Bot-guard re-baseline single and last. Branch unmerged pending acceptance surface.

Applied: notes on rows 1.94 and 1.166, statuses unchanged. The 39/39 melee count is a result on the unmerged per-bone branch, so main-line counts on 1.166 stay 34 live and 5 parked until it merges. The ledger writer did not check the branch.

## Class A/B harness-constant and facing rulings (2026-12-05)

DECIDED 2026-12-05 (judge, CONDENSED by Main, not verbatim): Class A harness-constant re-derivation blessed (constants from the measured doc only with per-line derivation comments; recorded outcomes failing under measured constants go to named-divergence, no nudging; binary-recorded boundary distances like backstab 36.8/36.9 stay the assertion). Class B decision tree: archive yaw found -> measured facing wins, and front/back failure then indicts the armed-pose geometry (merges with swing38 probe); archive lost -> side-on reconstruction accepted as labeled assumption, mandatory comment "victim facing reconstructed side-on (session records lost); consistent across N pins; reopens if the armed-pose geometry probe revises onehanded frame-0". Sandbag downgrade per condition (d) only after the issue #68 hg check. swing38 probe widened to validate the onehanded arms-horizontal frame-0 layout across all frames/blends. Sequence: classification, probe, single bot-guard re-baseline, acceptance report; branch unmerged.

Applied: notes on rows 1.94 and 1.166, statuses unchanged. No pin is downgraded by this entry. The sandbag downgrade waits on the issue #68 hitgroup check. The ledger writer did not check the branch or the archive.

## swing38 accepted named divergence (2026-12-05)

DECIDED 2026-12-05 (judge, verbatim): "1.166 addendum (2026-12-05, judge-ruled): swing38 (+38 deg up-swing, binary stomach 18) is an ACCEPTED NAMED DIVERGENCE after pose-space exhaustion (#444 probe: no model pose puts a stomach box on the ray; first-hit so no flinch; uniform margin falsified by boundary pins). Sim keeps measured per-bone geometry; divergence recorded, not fixed. Reopen on retail trace introspection or a second stomach/legs pattern."

Judge side note (condensed by Main): the probe shows the arms-horizontal layout is model truth (invariant across all 18 aim poses AND idle1), not an emitter artifact. With the archive confirmed absent, front/back-facing chest shots at armed victims genuinely pass through arm boxes in model space, so the binary's logged chest values and the side-on reconstruction remain the coherent read. The reopen trigger on those Class B pins: any revision of the armed-box layout. This closes the earlier flag on the arms-horizontal layout.

Applied: notes on rows 1.166 and 1.94, statuses unchanged. Not checked by the ledger writer: the #444 probe output.

## KARIM DEVIATION: appearance menu removed (2026-12-05)

DECIDED 2026-12-05 (judge ledger text, verbatim, relayed by Main): "KARIM DEVIATION (2026-12-05, verbatim): 'I think we can drop costume selection and just assign a random variant of the color that we have as a selection right now.' The 1.6 model-selection menu (HandleMenu_ChooseAppearance / joinclass) is REMOVED: no appearance menu at any point; each player is assigned a random variant of their team color on join. Retired with it: menu-gated spawning, joinclass command path, the own-team model-change path, menu-sitter exclusions in spawnable counts and the TeamExterminationCheck gate, and the #338/#421-era tests. Random variant assignment is cosmetic only (art, exempt) - appearance value no longer gates spawn, win checks or respawn."

Judge flags for the affected rows (relayed by Main): the model and appearance menu row becomes an explicit KARIM DEVIATION; rows 1.205 and 1.186 menu-sitter exclusions become moot; row 1.187 late-join window is unchanged; the row 1.86 audit line "Appearance picker not ported (art, exempt)" is superseded. One product edge went to Karim as FYI at 10:40 PM: own-team pick's stock Kill() loses its reason without models, default harmless no-op unless he objects (no reply yet).

Applied: row 1.205 status is DEVIATION (this moves it from the [R]/PORTED bucket to the open/deviation bucket, as 1.206 does), 1.186, 1.187 and 1.86 carry notes. The code retirement is the implementer's lane and was not confirmed merged at this entry.

## Per-bone hitboxes landed on main (2026-12-05)

Relayed by Main: the per-bone integration branch merged to main (merge commit 1833ae2, follow-up c19e2e0, a comment nit with judge wording). Per-bone hitboxes landed: 11 AimPose classes, frame-0 tables, inverse-rigid-bone trace, duck z-scale, pose from the victim's wielded weapon; engine-faithful melee hull trace; bot guards re-baselined once for the final geometry; seed-12 quarantine lifted; swing38 parked as an accepted named divergence. The judge is flipping the master-list hitbox row to VERIFIED (text not yet received).

Ledger writer checks on main: hitbox-geometry plus melee-oracle-fixtures 47/47 green. melee-oracle-fixtures has 39 pins, 34 live and 5 parked. The four stab pins (stabn20, -42, -50, -60) still sit under the knife-line-path parked set, and they fail when un-parked, so they are not passing on main. That conflicts with the relayed "39/39 under poses". Raised with Main; no label changed. Row 1.94's label is not changed until the judge text for the flip arrives.

## Row 1.94 VERIFIED (per-bone), melee count resolved (2026-12-06)

DECIDED 2026-12-06 (judge, verbatim): "Row 1.94 (judge ruling, 12-06, merge 1833ae2): VERIFIED - per-bone hitbox model. Bullets trace rotated per-bone boxes in bone space across 11 measured aim-pose classes at frame 0 (generated tables from docs/hitbox-bone-armed-frame0.md, #437, seq 19 ref_aim_onehanded center cell); every distance constant in the geometry tests is a slab-computed entry plane of the committed matrices along the stated ray, not a fit. The right arm is no longer provisional: the arms-horizontal onehanded layout is model truth, confirmed by the sandbag rig's binary-logged 5/6 ARM hits (issue #68). The interim stomach z0 placement is superseded by the measured Spine boxes and flips with the model. NOT flipped: the ducked pose stays [R] (z-scale preserves the box translation; the ducked-pose rig probe is still queued and reopens this), and the unrecorded-victim default onehanded stays a LABELED ASSUMPTION (reopens if the armed-pose geometry probe revises onehanded frame-0). Third-person poses remain accepted-as-unknown under 1.126 (Karim 12-04 blocky-art ruling)."

Melee count (judge, relayed by Main): main line is 34 live plus 5 parked = 39, and "39/39" meant 34 live passes plus 5 it.fails parks failing as expected. The five parks are 4 KNIFE_LINE_PATH (stabn20, -42, -50, -60) and 1 UNION_APPROX (swing38, accepted named divergence #444), each with queued or documented follow-ups. The judge ruled that a park under a named, characterized label with a queued follow-up counts toward the acceptance gate. This resolves the count question the ledger writer raised in #447.

Applied: row 1.94 status is VERIFIED (per-bone), replacing part VERIFIED, with the ducked pose and the onehanded default carried as not flipped. Row 1.166 records the count resolution. Not checked by the ledger writer: the slab-computed distance constants and the issue #68 5/6 ARM hits.

## Appearance menu code retirement merged (2026-12-06)

Relayed by Main: merge commit 36a4ef7ab697c7f161cf5e3f1486763965b293af (costume-random-variant 3e04fcf merged on top of 5ed4681), reviewed and approved. Implements the 1.205 Karim deviation as recorded: random variant 1 to 4 of the team color assigned at creation for all players from a dedicated RNG stream; menu, joinclass and menu-sitter gating retired; own-team pick is a harmless no-op (living and dead, Room-level pin); cross-team living switch keeps Kill() semantics. Row 1.205 notes the merge and its status text no longer says the code retirement is unconfirmed. The ledger writer did not read the diff.

## Karim product-call input: hitbox subdivision (2026-12-06)

KARIM (2026-12-06, verbatim, relayed by Main from the judge): "Feel free to break up the player models into smaller chunks as needed to get the hitbox parity right."

Judge's recorded scope (relayed by Main): player-model geometry may be subdivided however needed (finer bones, split boxes, additional measured pose classes, per-pose ducked tables, sub-frame granularity) wherever it closes a hitbox-parity gap; parity wins over model simplicity. Row 1.94: the ducked-pose commission is no longer constrained to the z-scale approximation; if the probe shows pose or weapon-dependent ducked geometry, measured ducked pose classes may be added, and z-scale stays until then. Row 1.166: if the stab probe shows the whiff band is geometry, subdivision and pose granularity are pre-authorized; mechanism-first holds. Row 1.126 third-person poses are unchanged (art ruling, not hitboxes). The measurement bar and the no-Valve-assets rule are unchanged. Applied as notes on rows 1.94 and 1.166. This is a permission, not a measurement, so no status or label changes.

## Karim deviation: bot host controls (2026-12-06)

KARIM (2026-12-06, verbatim, relayed by Main): "instead of letting me add bot counts to teams, just have a 'team max size' that applies to both and 'fill empty slots with bots' that dynamically fills and prunes bots as player counts change."

Judge text (relayed by Main): 1.174 host controls are a Karim deviation. Per-side host bot counts are retired. The host sets one team max size M (both teams) and a "fill empty slots with bots" toggle. Fill on is stock bot_quota_mode fill semantics with quota M per side: bots top up each side to M minus its humans, are pruned as humans join, and topped up as humans leave. Fill off means no bots, and toggling off prunes all. Humans are never pruned. bot_join_after_player gating is unchanged. This moves fill semantics closer to stock; the deviation is host controls only. Defaults, labeled assumption: M=6, fill on. Karim accepted the judge recommendation that the replica has no auto-assign team button (accepted product simplification); the 1.174(d) N/A stands. Recorded before the code merged; the 1.174 status cell moves when it does.

## FIXES/ADD sweep corrections (2026-12-06)

Judge ruling relayed by Main, cites verified by the judge. Four text corrections, no code change. Rows 1.156 (live SG550 ADD branch wpn_sg550.cpp:191-195), 1.160 (fall damage FIXES gate player.cpp:5410-5412, self attacker :5421-5423, health delta unchanged), 1.137 (live ADD case player.cpp:2447-2455), 1.86 (FIXES unassigned-team deny path client.cpp:1896-1903). Sweep result: 48 gated non-bots rows, 44 clean, 2 mismatches (1.156, 1.160), 1 stale cite (1.137), 1 text gap (1.86). Corrections are appended to the rows; the earlier row text is left in place and marked superseded.

## Karim decisions: bot host controls landed, autobalance default (2026-12-06)

KARIM (2026-12-06, relayed by Main): autobalance defaults on, matching the source default; the earlier off-by-default [U] is superseded (rows 1.86, 1.101, 1.175). Row 1.174 host controls landed in #464 (main a5ca374): team max size (default 6) plus a "fill empty slots with bots" toggle with a difficulty dropdown (default fill ON), no auto-seat or auto-assign team button, and the Practice vs bots home button removed. The 1.174 status moves to a recorded deviation (host controls only). Row E30 text replaced: the in-page practice placement was removed in #469, so there is no second placement to compare and the parity target is moot; status stays UNCHECKED, owner may close it.

## Correction: USP silencer toggle is 3.13 s (2026-12-06)

Appended correction; earlier lines stay as history. The USP entry above says the silencer toggle is 3.0 s, "the 3.13 s alternate source branch is ruled out", and that the flip blocks fire for 3.0 s. Superseded by the judge ruling of 2026-12-06 (relayed by Main): silencer toggle 3.13 s (USP_ADJUST_SIL_TIME under REGAMEDLL_FIXES, weapons.h:518-522; the oracle builds with FIXES on). The replica was changed in #512 (5332f59). Measured on the rig in #514 (e49371f): docs/usp-silencer-toggle.md and packages/sim/test/fixtures/oracle/usp-silencer/usp-sil2 (nextattack 3.12 right after the toggle row, first shot 315 ticks after it, flags.make has REGAMEDLL_ADD, REGAMEDLL_API and REGAMEDLL_FIXES). The 3.0 s figure was a pre-oracle stock measurement. The flip at toggle start remains source-pinned [R].

## Rig artifact: natural-run oracle captures used g_flBotCommandInterval = 0.0 (2026-12-07)

Appended; earlier entries stay as history. Relayed by Main from the judge and the path 2 provenance check: every natural-run oracle capture came from a rig that carried the edit g_flBotCommandInterval = 0.0 (stock 1.0/30.0), part of the original rig recipe since 12-04 (rig-recipe/regamedll-rig.patch, tools/regamedll-rig/duz-replay-hook.patch, tools/regamedll-rig/README.md:19). It froze the bot aim spring and made bots think every server frame (#710 d7c08fb, docs/oracle-f10-view-spring.md). Driven replays that write v_angle from CSV are unaffected (accel, airstrafe, decel, duckwalk, freeze, weapon fixtures, spawn-drop, session v1 and v2, mapdrop, water-jump #677 and #704, pose grids, bone dumps, E2 cadence traces). Rows citing the natural-run captures are tagged SUPERSEDED-PENDING-RERUN in docs/fidelity-coverage.md; their bars are kept. New rows 1.251 to 1.254 record the source cadence rules. The stock rerun is pending.

## Stock-rerun correction: natural-run env and hunk 13 (2026-12-07)

Appended; earlier entries stay as history. Relayed by Main, doc read by me: #733 (dacf0f1) corrects docs/oracle-stock-rerun.md. The natural runs had DUZ_STALL=1 and DUZ_IN=/nonexistent. Rig hunk 13 (MaintainBotQuota early return) is classed behavior-affecting but inert by logged evidence (12 entities constant, team totals within 1, 0 kick lines). #731 (7deb274) is the TRACE on/off A/B for the clobber audit, scope fire-frame vectors only. The hit-group mix is available in natural runs through DUZDMG (post-multiplier, post-armor). The rig-stock claims in rows 1.256 and 1.262 carry this correction.

## DELIBERATE label for water behavior (2026-12-07)

Appended; earlier entries stay as history. Basis, relayed by Main from the owner on 2026-12-07 3:53 AM: "If og 1.6 bots are just drowners, I'm ok with our bots being a bit smarter on that. This is why I care more about sim v sim than nailing the bot behavior." Ruling relayed by Main 2026-12-07 10:24 AM from the judge: where the sim bots are smarter than the stock bots on drowning, water routing and hunt-dive outcomes, the row is labeled DELIBERATE (Karim, Dec 7 3:53 AM), the stock measurement stays as reference, and no bar applies. Not covered: physics, damage including falls, void deaths, bugs, stuck behavior, jam rates. Applied in docs/fidelity-coverage.md on rows 1.223 and 1.248. DELIBERATE is a deviation from the reference game that the owner accepted; it is not a source-faithful result.
