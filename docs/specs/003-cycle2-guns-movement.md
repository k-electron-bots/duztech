# Spec 003: Cycle 2 - perfected gun set (USP, M4A1, AWP), movement edges, wall penetration

This spec REPLACES the stale claims in spec 002: "24 firearms + knife" (cycle 2
ships 4 guns only), "moving makes me 10x inaccurate" (the reference model is
per-weapon state tables, not a 10x rule), "bhop 1.2x" (BHOP_CAP_MULT is an
unverified invention; slice 2g either deletes it or verifies it), and "tune by
feel" (banned for weapon numbers by owner directive: no number ships without
VERIFIED harness evidence or an explicit [R]/DEVIATION tag).

## Problem Statement

The bar is gameplay-indistinguishable from the reference game on the reference arena.
Today only the glock meets it (verified tick-for-tick against the reference
server). The M4A1 and AWP the arena actually spawns, and the USP the Blue team
spawns with, still run on recalled [R] numbers; several shipped values are
known-wrong (glock rangeMod 0.725, damage without the floor step, team sides
flipped vs the reference spawn layout). Movement has open fidelity gaps the
first harness runs did not cover (walk-key scaling, stairs on real hulls, edge
friction, ledge-duck cases, the duck view-height curve, the invented bhop cap).
Bullets stop at the first wall; the reference penetrates.

## Solution

Port every harness-verified reference number into the sim for the perfected
weapon set (glock, USP, M4A1, AWP), generalize the measurement harness so each
remaining fact is a cheap run instead of a bespoke probe, flip team sides to
the reference spawn layout, and measure-and-port wall penetration and the
remaining movement behaviors. Anything not yet measured is tagged [R] or
DEVIATION, never silently shipped.

Owner decisions already made (do not re-open):
- Guns only this cycle: glock (done), USP, M4A1, AWP. The other 20 firearms
  are parked: measurement tables stay in the code, no cycles are spent on them.
- No buy store, no loadout path.
- Teams: Red (T) east on info_player_deathmatch spawns, Blue (CT) west on
  info_player_start spawns, per the reference layout. Team-correct spawn
  pistols: Blue = USP, Red = glock.
- Manual team picker, bots optional, unbalanced teams legal, match start gated
  on both teams having at least one player (all already shipped; unchanged).
- Freeze time exists: 3 s, stays UNVERIFIED this cycle.
- Knife and grenades deferred.

## User Stories

1. As a Blue (CT) player, I spawn on the west side of the arena with a USP, so
   the match layout matches the reference map.
2. As a Red (T) player, I spawn on the east side with a glock, so the match
   layout matches the reference map.
3. As a player picking up an M4A1, it does 32 base damage with rangeMod 0.97,
   so fights at arena distances feel like the reference.
4. As a player, M4A1 damage at range is quantized the reference way (floor
   after range scaling, before the hit-group multiplier), so breakpoints
   (shots-to-kill at a distance) match exactly.
5. As a player, the M4A1 fires every 9 frames (~0.0875 s) and reloads in
   3.05 s, matching the reference cadence.
6. As a player, the M4A1's first 7 shots land on one tight standing spread and
   the 8th jumps to the accuracy cap, so tapping and spraying have the
   reference's rhythm.
7. As a player, M4A1 recoil climbs and caps per the reference KickBack table
   for my stance (stand/duck/move/air), so spray control transfers.
8. As a player, I can toggle the M4A1 silencer: a 2.0 s attach/detach that
   blocks firing, then 33 base damage at rangeMod 0.95 with its own spread
   table (less accurate standing, 0.025 vs 0.02 unsilenced).
9. As a player picking up an AWP, one chest shot kills at arena ranges (115
   base, rangeMod 0.99), and damage does not depend on zoom.
10. As a sniper, right-click cycles zoom 90 -> 40 -> 10 -> 90 FOV with a 0.3 s
    cooldown between toggles, matching the reference.
11. As a sniper, after a scoped shot my view drops to 90 for the bolt cycle
    (146 frames) and re-zooms to my last zoom automatically, because the
    reference server does that.
12. As a sniper, reloading while zoomed unzooms me, matching the reference.
13. As a sniper, scoped standing spread is 0.001 rad, scoped ducking is
    perfect (0.0), moving costs 0.1/0.25 by speed, airborne is hopeless
    (0.85), and firing unscoped adds 0.08 to whatever applies.
14. As a sniper, the AWP kicks straight up 2.0 with no lateral drift and no
    cap, decaying per the global punch-decay rule.
15. As a sniper, carrying the AWP caps me at 210 u/s, 150 while zoomed.
16. As a Blue player, my spawn USP does 34 damage at rangeMod 0.79 with a
    12-round magazine, 15-frame semi cycle, and 2.7 s reload.
17. As a player, I can fit the USP's silencer (3.13 s toggle,
    USP_ADJUST_SIL_TIME under REGAMEDLL_FIXES, weapons.h:518-522; the oracle
    builds with FIXES on) trading damage 34 -> 30 for a different spread
    table (0.15 standing factor vs 0.10 unsilenced).
18. As a player, USP accuracy is time-based: shots closer than 0.3 s apart
    degrade accuracy toward the 0.6 floor; slower shots recover toward 0.92.
19. As a player, every gun's damage follows head x4, chest x1, stomach x1.25,
    arms x1, legs x0.75, so where I aim matters the reference way.
20. As a player, view punch decays exactly like the reference: vector length
    reduced by (10 + 0.5*len) per second, every frame, before weapon fire.
21. As a player, when I release the trigger my shot counter recovers after
    0.4 s at one shot per 0.0225 s (capped at 15), and pistols reset
    instantly, so burst discipline matters.
22. As a player, I can shoot through the arena's penetrable walls: each ammo
    type has the reference's penetration power and damage loss per material,
    measured shooter-to-target through the real walls.
23. As a player, holding walk scales my input the reference way
    (cl_movespeedkey 0.52 applied to the command, verified against the server
    including diagonals), so walk-peeking is reference-quiet and reference-fast.
24. As a player, stairs behave like the reference on the real BSP hull, not
    like boxed treads, if the two differ.
25. As a player, edges (pit lip, stair tops, plateau edges) apply reference
    edge friction or reference-confirmed absence of it, standing and ducked,
    at any approach speed and angle.
26. As a player, duck-walking off a ledge, unducking under a low ceiling, and
    duck-walking at an edge behave exactly like the reference.
27. As a player, my view height follows the reference's per-frame curve during
    the 0.42 s ground duck, not an assumed linear ramp.
28. As a player, bunny hopping is limited only by the verified post-jump
    slowdown timer - if the invented 1.2x cap adds anything the reference
    doesn't have, it is deleted.
29. As an engineer, I can run any weapon through one weapon-agnostic harness
    probe and get the same CSV record format, so every future number is one
    run away.
30. As an engineer, every sim expectation comes from a recorded harness CSV
    checked in next to the test, never recomputed from the sim's own formula.

## Implementation Decisions

### Global models (verified once, applied to every weapon)

- Damage pipeline: applied damage = hitgroupMult * floor(base *
  rangeMod^(dist/500)). The floor runs AFTER range scaling and BEFORE the
  hit-group multiplier, so post-multiplier damage can be non-integer (legs
  23.25). Evidence: AK 34.99/34.99/33.99/33.99 at 256/512/1024/1280u against
  true values 35.63/35.26/34.54/34.20; headshot 135.99 at 1024u = 4*34 - 0.01.
  Distance stays origin-to-origin (already shipped). computeDamage gains the
  floor step; every weapon test's expected values come from the harness.
- Hit-group multipliers (VERIFIED for all weapons): head x4, chest x1,
  stomach x1.25, arms x1, legs x0.75. Evidence: stomach 38.74 =
  floor(32*0.97^1.024)*1.25 - 0.01 (hitgroup 3); legs 23.24 = 31*0.75 - 0.01
  (hitgroup 7); head/chest verified earlier on glock/AK/M4. The sim's
  four-box model (head/chest/stomach/legs) already matches; arms fold into
  chest x1. Leg shots in the harness need ~5.5u of Y offset (model faces +x,
  leg hitboxes straddle center).
- Punch decay (PM_DropPunchAngle), every RunPlayerMove frame BEFORE weapon
  fire: len = |punchangle| (3D); len -= (10 + len*0.5) * frametime; clamp at
  0; rescale the vector. Frametime is 0.01 s on the reference server (corrects
  the earlier 10.5 ms note). Verified to 4 decimals against per-frame CSVs.
- Shots-fired recovery: on fire-button release, shotsFired = min(shotsFired,
  15), recovery starts 0.4 s later, then -1 per 0.0225 s until 0. Pistols
  reset to 0 immediately on release. No decrement while the button is held.
- Bullet RNG: the seed-table LCG is already ported (commit 1567789); each
  bullet draws seeds seed+0..3 as two x/y pairs. Harness caveat: a fake
  client's draw is constant per server run (same seed across restarts), so
  spread tests measure the envelope, not draw variety.
- KickBack contract (verified on AK, shared shape for M4A1/USP/AWP):
  parameters (upBase, lateralBase, upMod, lateralMod, upMax, lateralMax,
  directionChange). Shot 1 adds (upBase, lateralBase); shot n>1 adds
  (upBase + upMod*n, lateralBase + lateralMod*n); cumulative per-axis clamp at
  (upMax, lateralMax); the lateral sign flips when RANDOM_LONG(0,
  directionChange) == 0. All zeros after the first two params = flat vertical
  punch.

### Correction tickets (land first)

1. Glock rangeMod 0.725 -> 0.75 plus the floor() step in the damage pipeline.
   The shipped 0.725 was fitted before the floor step was known; the source
   constant is GLOCK18_RANGE_MODIFER = 0.75 and the floor-fit check refutes
   0.725 (25*0.725^x gives 12.95 -> floor 12 at 1024u; the reference printed
   12.99 -> 13). Update the glock tests' expected values (23/18/13 at
   128/512/1024u unchanged, now produced by floor(25*0.75^x)) and the ADR 0004
   ledger entry that recorded 0.725 as VERIFIED.
2. ADR 0004 exists twice (fidelity-ledger and reference-fidelity). Merge or
   renumber in this cycle's first commit (proposed: keep 0004-fidelity-ledger
   as the ledger, renumber the other to 0005).

### Slice 2a: harness generalization

- One weapon-agnostic probe config drives any run: S x y z yaw pitch
  weapon_name csw_id (shooter; csw ids glock 17, usp 16, m4a1 22, ak47 28,
  awp 18); T x y z armor (target, driven through RunPlayerMove every frame -
  required or the hitbox cache goes stale); N frames attack [pattern] where
  attack is 0=never, 1=toggle(semi), 2=HOLD(auto), and pattern segments are
  B<frames> (button down), P<frames> (pause), Z<frames> (IN_ATTACK2 = 2048 tap
  on the first frame).
- CSV record format (one file per run): plain rows frame,clip,punch0,punch1,
  punch2,hp (hp pre-reset; true damage = 10000-hp); D,frame,predmg,hitgroup,
  armor (predmg reads floor(scaled)-0.01, a constant hook artifact);
  I,frame,skip,sx,sy,sz,ex,ey,ez (tracelines over 100u, for spread envelopes).
- Operating notes that must land in the harness docs: pad patterns with P256
  (deploy eats ~260 frames); use B3 minimum (1-frame presses are unreliable);
  server frames are 10 ms; corridor geometry: shooter (-2500,-988,-64) yaw 0,
  near wall at x=-1988 (512u), far wall at x=-912 (1588u max distance).
- Hit-group confirmation: multipliers are VERIFIED globally; 2a adds one
  standing confirmation run (one stomach + one legs shot) per newly ported
  weapon so each weapon's CSV set is self-contained.
- The harness and its CSVs stay out of the repo (private tooling); the spec
  and tests quote the measured values with their run date.

### Slice 2b: M4A1 + AWP gun core

M4A1 (silencer branch included):
- damage 32, silenced 33 (the silencer does MORE damage - source fact,
  harness-confirmed in-slice); rangeMod 0.97, silenced 0.95; head x4 global.
- Cycle 9 frames (0.0875 s, ~686 rpm) VERIFIED. Reload 3.05 s both configs
  (harness confirm in-slice). Maxspeed 230 (harness confirm in-slice).
- Silencer toggle is SecondaryAttack: GetNextAttackDelay(2.0) blocks firing
  for 2.0 s (harness confirm in-slice).
- Accuracy (SOLVED, m4scatter2.csv, 30 shots + m4pershot per-shot series,
  2026-12-03): m_flAccuracy is a STORED value, not recomputed at fire time.
  Deploy writes the deploy accuracy 0.2 (source Deploy); a successful reload
  START re-arms it and zeroes the shot counter (source Reload); after each
  shot it is replaced by min(1.0, floor(n^3 / 220) + 0.3) with n the
  post-increment integer counter (source-read formula; rig-confirmed
  ordering: a stale value fires first, the update lands after it). Standing
  spread = 0.02*acc is 0.004 rad on the deploy shot, 0.006 rad flat for the
  rest of the burst through shot 7, and jumps to 0.02 at shot 8 (measured
  0.00442 const shots 2-7, 0.01476 const shots 8+, ratio exactly 1.0/0.3).
  Idle decays ONLY the shot counter, never the stored accuracy (rig,
  2026-12-03: after a spray to the cap and 1.5 s idle the next shot fires at
  the stale 1.0, cone 0.0203, and the one after at 0.3, cone 0.0063). So
  "spaced shots settle back at 0.3" holds only for the 1-shot case (fire
  once, idle, fire again); after a real spray, idle leaves the stale value.
  Generalized form (per weapon, source-led): stored acc, Deploy/Reload write
  the weapon's value, post-shot replacement min(cap, floor(n^3 / DIVISOR) +
  base).
- AK-47 / Galil / AUG / SG552 (issue #91, source-read constants relayed
  2026-12-03): stored acc; deploy 0.2 all four;
  reload 0.2 (AUG reload 0.0). RIG-VERIFIED 2026-12-03: AK n^3/200+0.35
  cap 1.25 (deploy 0.2, reload 0.2, idle-stale all confirmed); Galil =
  the AK model, divisor 200 confirmed; AUG floor(n^3/215)+0.3 cap 1.0
  (cap flips at post-shot 6, deploy 0.2, reload resets to 0.0, stand cone
  0.02*acc like the M4) - the rig CORRECTED the source-led ASSUMED base
  0.35 / cap 1.25. SG552 RIG-VERIFIED 2026-12-03, M4-identical:
  floor(n^3/220)+0.3 cap 1.0 (plateau 0.3 shots 1-6, cap stored from shot
  7), deploy 0.2; reload 0.2 source-quoted; cones ASSUMED (legacy
  fallback, NOT the source 0.02*acc - unmeasured on the rig). With base 0.35 and
  cap 1.25 the stored acc only ever reads 0.35 (shots 1-5) or the cap
  (shot 6+), so the divisor is not behaviorally distinguishable between
  /200 and /215 on those guns. M4 divisor 220 rig-confirmed 2026-12-03
  (cap flips post-shot 7). Empty-clip reload resets rig-confirmed:
  M4 0.2, AK 0.2, USP 0.92, AUG 0.0.
  Per-stance cones remain the legacy placeholders (UNVERIFIED) except the
  AUG stand cone (rig 0.02*acc); AUG move/air fall back to the legacy
  placeholder normalization.
- Corroboration (Dec 3, direct m_flAccuracy dumps at the weapon entity):
  0.2 at construction, 0.3000 flat through shot 6, 1.0000 from shot 7's
  post-shot read - the acc update lands AFTER the shot fires, so shot n fires
  with the (n-1)-based value above and the jump shows in shot 8's envelope.
  Move/air branches measured CONSISTENT same session (draws 0.6-0.75 of the
  0.035+0.07*acc / 0.035+0.4*acc bounds incl. the int-division plateau).
- Spread tables: unsilenced stand 0.02*acc, move >140 u/s: 0.035+0.07*acc,
  air: 0.035+0.4*acc; silenced stand 0.025*acc (LESS accurate standing), same
  move/air. Moving threshold for the M4A1's branch is 140 u/s.
- KickBack per stance, ALL FOUR VERIFIED 2026-12-03 (recorded runs, 6/6 shots
  within 0.00001, clamps exact): stand (0.65,0.35,0.25,0.015,3.5,2.25,7) -
  m4stand-20261203.csv, cap 3.5 at shot 6; duck (0.6,0.3,0.2,0.0125,3.25,2.0,7)
  - m4duck-20261203.csv, clamps 3.24999/2.0; move (1.0,0.45,0.28,0.045,3.75,3.0,7)
  - m4move-20261203.csv; air (1.2,0.5,0.23,0.15,5.5,3.5,6) -
  m4air-20261203.csv, clamps 5.5/3.5, landing clamps down to the standing set.
  Branch correction (harness, same runs): the KICK move-branch triggers on any
  2D motion (>0), not >140 like the spread branch; kick branch order is
  move(>0) -> air(!ONGROUND) -> duck -> stand, so running-jump shots use the
  move set. Kick values add post-decay: kick_n = base + (n-1) x modifier, with
  direction flips per the direction-change draw.
- FireBullets3: range 8192, penetration 2, BULLET_PLAYER_556MM.
- Damage spot checks: 31 at 512u VERIFIED (floor(32*0.97^1.024)=31).

AWP (zoom states, auto-rezoom, scoped spread table included):
- damage 115, rangeMod 0.99, head x4; clip 10; reload 2.5 s; cycle 146 frames
  (1.45 s + quantization) - all VERIFIED. Damage does not depend on zoom
  (scoped fov-40 shot at 512u: 113 = floor(115*0.99^1.024)).
- No accuracy-growth model: spread is state-based only. Scoped: standing
  0.001, ducking 0.0 (perfect), moving >10 u/s 0.1, >140 u/s 0.25, airborne
  0.85. Unscoped adds 0.08 to the applicable value (unscoped standing 0.081
  VERIFIED). Scoped-scatter at 1588u is sub-resolution (0.001 rad = 1.6u) and
  unmeasurable with the constant-draw fake client; the source value stands.
- Zoom: SecondaryAttack cycles FOV 90 -> 40 -> 10 -> 90 with a 0.3 s secondary
  cooldown per toggle. Firing zoomed sets fov 90 for the shot and arms
  server-side auto-rezoom (resume-zoom flag + last-zoom); when the primary
  cooldown expires (~146 frames) the zoom restores one step. Reload while
  zoomed forces fov 10 then a SecondaryAttack, landing on 90 (unzooms). All
  VERIFIED (awp5/6/7 runs + source).
- Maxspeed 210, 150 while zoomed (speed resets on zoom change). The sim
  currently hardcodes the scoped cap; it must follow the weapon's zoomed value.
- Punch: KickBack(2.0,0,0,0,0,0,0) - flat 2.0 up per shot, no lateral, no cap,
  decaying under the global PM_DropPunchAngle rule. VERIFIED.
- FireBullets3: range 8192, penetration 3, BULLET_PLAYER_338MAG.

Team-side flip (ships with 2b): Blue (CT) west on info_player_start, Red (T)
east on info_player_deathmatch. The map loader currently assigns
info_player_start to T and info_player_deathmatch to CT - swap them. Spawn
pistols already follow the team (T glock / CT USP); after the flip that is
Red glock east / Blue USP west. Spawn facing follows the flip (face the arena
from each side). Update player-facing labels and the ADR 0004 line that
currently reads "RED (west spawn side) and BLUE (east)".

### Slice 2c: USP + team-correct spawn pistols

USP (source-extracted; every line below is harness-confirmed in-slice before
it ships unmarked):
- damage 34 unsilenced / 30 silenced; rangeMod 0.79 both modes; maxspeed 250;
  reload 2.7 s; clip 12; reserve 100 (45ACP); muzzle flash only when
  unsilenced.
- Cycle 15 frames (0.15 s) both modes. Semi-auto: a held trigger does not
  re-fire (shotsFired > 1 blocks); pistols reset the counter on release.
- Silencer attach/detach: 3.13 s VERIFIED (oracle rig,
  docs/usp-silencer-toggle.md, oracle/usp-silencer/usp-sil2);
  USP_ADJUST_SIL_TIME under REGAMEDLL_FIXES, weapons.h:518-522 (the oracle
  builds with FIXES and ADD on, judge-ruled 12-06; the stock branch is 3.0 s).
- Accuracy is time-based (not shot-count): acc inits 0.92 on deploy; per shot
  acc -= (0.3 - dtSinceLastShot) * 0.275, clamped to [0.6, 0.92]. Rapid fire
  (dt < 0.3) degrades; slow fire recovers toward 0.92.
- Spread = factor * (1 - acc): unsilenced stand 0.10 (0.008 rad at acc 0.92),
  duck 0.08 [R - same deliberate fake-client duck limitation as M4A1], move (any 2D velocity) 0.225, air 1.2; silenced stand 0.15,
  duck 0.125 [R], move 0.25, air 1.3. Silenced is LESS accurate standing.
- Harness verification (Dec 3, direct m_flAccuracy dumps + spread envelopes):
  acc starts 0.92, shot 1 fires AT 0.92 (first-shot decay skip), then decays
  ~0.036/shot at the 15-16 frame cadence to a measured floor of 0.6000 - the
  [0.6, 0.92] clamp is confirmed at both ends. Move (0.225), air (1.2) and
  silenced-stand (0.15) branches measured CONSISTENT: all envelope draws land
  inside the cone at 0.4-0.7 of the (1-acc)-scaled bound. Consistency-level
  only: draws cluster near-constant per phase, so envelope-max fitting is not
  possible on the rig.
- Kick: KickBack(2.0,0,0,0,0,0,0) - the generic flat punch, same family as the
  glock's solved model. Measured accumulation under the global decay rule at
  160 ms cadence: -2.00 after shot 1 growing to -4.32 by shot 12 (decaying
  increments, equilibrium near |punch| ~5).
- Harness runs: 15-frame interval, damage/rangeMod at distances, silenced
  damage 30, toggle duration, reload 2.7 s, accuracy decay/recovery curve (two
  shots at varying dt, spread envelope via hit/miss at 512u+), duck spread.

Spawn pistols: already team-correct in the spawn logic (T glock / CT USP); the
flip in 2b makes that Red glock / Blue USP. This slice adds the tests that pin
it: a Blue spawn carries a USP, a Red spawn carries a glock, on the correct
side of the map.

### Slice 2f: wall penetration (last gun slice, after 2b and 2c)

- Model: each ammo type carries the reference's penetration power (FireBullets3
  pen count: AWP 3, M4A1 2, glock/USP extracted from source during this slice)
  and per-material damage loss, measured shooter-to-target through the arena's
  actual walls (not a synthetic wall set).
- Runs: for each of the 4 weapons x each arena wall material/thickness that
  separates plausible fight lines: fire through the wall at a set distance,
  record D rows for through-wall hits vs open-air baselines from 2b/2c, derive
  the loss factor, and record whether penetration stops (pen count exhausted)
  where the reference stops.
- traceShot gains world penetration: a shot continues through penetrable faces
  with accumulated damage loss until its penetration budget is spent; the
  ledger records each material's verdict as VERIFIED or DEVIATION.
- Status: implemented (issue #5). Ported in packages/sim/src/penetration.ts and traceShot; replayed in
  packages/sim/test/wallpen-harness.test.ts. Verdicts and the [R] table are in the fidelity ledger,
  "Slice 2f".

### Slice 2g: movement (independent of 2b-2f; can start any time)

- Walk-key command magnitude: the reference applies cl_movespeedkey 0.52 to
  the client command client-side. Measure the server response to scaled
  commands, including diagonal input, and port the observed model. The sim
  currently scales wishspeed by 0.52 after the weapon cap; the harness decides
  whether that is equivalent (then: VERIFIED tag) or wrong (then: port the
  command-magnitude model).
- Stairs: measure movement on the real BSP hull stair faces vs the sim's
  boxed-tread approximation BEFORE any general slope work. A mismatch here is
  a map-collision fix, not a slope-physics project.
- Edge friction: pit lip, stair tops, plateau edges; multiple speeds and
  approach angles; standing and ducked. The one existing run saw none at a
  plateau edge; every other edge is UNVERIFIED until measured.
- Ledge-duck cases: duck-walk off a ledge; blocked unduck under a low ceiling
  (build a synthetic ceiling if the map lacks one, tagged DEVIATION for the
  test fixture only); duck-walk at an edge.
- Duck view-height curve: trace the view offset per frame through the 0.42 s
  ground-duck transition. The sim's linear interpolation is UNVERIFIED; the
  harness curve replaces it or verifies it.
- Bhop cap: sweep entry speeds 300-450 u/s through chained hops. If the
  verified jump-slowdown timer (1315.789428 ms, ground scale 1 - t*0.00019)
  reproduces every observed landing speed, delete BHOP_CAP_MULT (1.2) - it is
  an invention. If something else caps speed, port what the harness shows.

## Testing Decisions

- Good tests observe external behavior at the existing seams, never
  implementation details: movement through stepPlayer (position/velocity, and
  eyeHeight for the view curve), guns through tryFire / tickGun / startReload
  / currentSpread (plus the zoom state the AWP adds), damage through
  traceShot / computeDamage (plus through-wall hits for 2f).
- Every weapon expectation is a recorded harness value: per-weapon
  shot-by-shot spread / punch / damage sequences replayed tick-for-tick
  against the measured CSV rows, exactly the packages/sim glock-harness test
  pattern (a MEASURED table quoted from the harness output with its run date,
  then a sim replay asserting each value). Movement slices replay recorded
  traces the same way.
- Expected values are the harness output, never recomputed from the sim's own
  formulas. Where the harness clock drifted (~5%), the test replicates the
  observed cadence, as the glock tests already do.
- Harness caveat baked into test design: a fake client's bullet draw is
  constant per run, so spread tests assert the measured envelope (offset
  magnitudes), never draw variety. Scoped-AWP scatter below measurement
  resolution is asserted from the source constant and tagged as such.
- Per-slice compliance evidence lands in docs/qa/<slice>/skills-compliance.md
  per skills/ADOPTED.md; ADR 0004 ledger rows flip to VERIFIED in the same
  commit as the behavior they record.

## Out of Scope

- Knife, grenades, and the other 20 firearms (parked; their table rows stay,
  tagged [R], no cycles spent).
- Buy menu, economy, loadout paths, bomb, rounds.
- General slope physics (blocked until the stairs measurement says it is
  needed), water/swim, sounds, new maps.
- Changing freeze time (3 s, UNVERIFIED) or match-flow rules.
- Auto team balance or reference-style auto-assign (owner chose the manual
  picker).

## Further Notes

- Verification conventions: VERIFIED = measured against the reference server
  this cycle or already ledgered as such; [R] = recalled, not yet measured;
  DEVIATION = known difference. Nothing ships unmarked.
- Reference: stock reference server (build recorded in ADR 0004) plus the
  reverse-engineered reimplementation (tag 5.28.0.755) for source constants.
  Where the reimplementation and the stock binary disagree (M4A1 accuracy
  counter direction), measurements win.
- Corridor limits: the measurement corridor maxes at 1588u; longer baselines
  need a new shooting lane, which 2a sets up if 2f needs it.
- AK-47 research is complete and parked with its owner-approved scope; its
  CSVs stay available if a later cycle unparks it.

### Slice 2h: camera view punch (client presentation, #7)

The sim owns the punch values; the client only renders them. No sim change.

- Snapshots carry `punchPitch`/`punchYaw` (degrees, positive pitch = kicked up) per player,
  read from the active gun. The client renders its own player's punch.
- Camera = mouse angles with `pitch - punchPitch`, `yaw + punchYaw`: the same mapping the sim
  applies to the fire direction, so the view points where shots go. Commands still carry the raw
  mouse angles (fire direction unchanged).
- Between snapshots the client decays the last punch with the sim's rule
  (len -= (10 + len*0.5) * 0.01 per 10 ms tick, VERIFIED on the USP replay).
- Values (cited, not re-measured): USP flat 2.000 pitch per shot, glock exactly 0.000
  (VERIFIED, usp-harness and glock-harness tests); M4A1 stand shot 1 = (0.650, 0.350) up/side, clamps (3.5 pitch / 2.25 yaw, stand set),
  recorded m4stand-20261203 (VERIFIED, PR #11). AWP kick is the flat generic KickBack in the sim.
- Note: the issue text quotes M4A1 shot 1 as (1.000, 0.450); the recorded standing replay is
  (0.650, 0.350). 1.000 is the move set. The recorded standing values are what the client shows.
- DEVIATION: the reference applies punch to the camera on the client every frame; here it
  appears when the next snapshot arrives (one snapshot interval plus latency) because the gun is
  server-authoritative and not predicted client-side. The snapshot samples after up to 4 ticks
  of decay, so the visible peak runs slightly under the true value (about 0.4 deg on a USP 2.0 shot).
- [R] the exact reference camera mapping of punch to view angles (sign and whether it adds to
  mouse angles) is recalled from the engine, not measured; the sign matches the verified
  fire-direction mapping.
- Tests: `apps/client/test/punch.test.ts` (mapping and decay against recorded values),
  `apps/server/test/punch-snap.test.ts` (USP punch reaches snapshots over real websockets).

### Slice 2i: first-person viewmodel shows the held weapon (client presentation, #16)

Client presentation only. No sim change and no gameplay effect.

- The local player's viewmodel draws the weapon in `PlayerSnap.weapon` (USP, glock18, M4A1, AWP,
  knife; any other id gets a generic block gun). Slot keys and pickups change `weapon`, so the
  viewmodel swaps with them. Hidden while scoped and while dead.
- Snapshots carry `silenced` (read-only copy of `GunState.silenced`, the only non-client change).
  USP and M4A1 draw silencer boxes when it is true and remove them when it is false. It doubles
  as the silencer-state indicator the playtester asked for.
- Shapes are boxes defined as data in `apps/client/src/viewmodel-spec.ts`; no external art. The
  viewmodel is rendered in its own pass with the depth buffer cleared, so it never clips into walls.
- REFERENCE: a fitted silencer is visible on the viewmodel in the reference game.
- INTERPRETATION (not measured): every gun's shape, proportions, colors, hands and sleeves, and the
  screen position and angle of the viewmodel.
- DEVIATION: the silencer appears when the sim state flips (at the toggle press, in the next
  snapshot). The reference plays an attach animation over the toggle time; we show no animation.
  No recoil, bob or reload animation on the viewmodel.
- Tests: `apps/client/test/viewmodel-spec.test.ts` (shape contract), `viewmodel.test.ts` (view state, hide rules, depth-clear order),
  `apps/server/test/silenced-snap.test.ts` (silenced reaches snapshots after a toggle: USP, M4A1, switch away and back).
  Rendered screenshots from the real client (all weapons, silencer on/off, scoped, dead, against a wall) are in `docs/qa/2i-viewmodel/`. Placement tunables live in `PLACEMENT` in `viewmodel.ts`.

### First-person flash under delayed rendering

The existing first-person muzzle flash keeps its 40 ms timer. If an eligible flash has not yet
been drawn when that timer expires, the next visible viewmodel draw can show it once, provided
the shot is less than 200 ms old. A hidden viewmodel, weapon change, silenced shot, or expired
shot discards the undrawn flash. No scope, damage, networking, firing rate or remote FX change.
The viewmodel render seam and a controlled delayed-frame browser fixture distinguish an undrawn
expired flash from a flash that was already rendered normally.

### Preview: localized confirmed-hit spatter

After a positive-damage, nonlethal enemy hit, the shooter sees a small cluster of muted green
flecks that spreads slightly and fades. The mark is depth-tested at the visible opponent's
rendered hitgroup region, not at a reconstructed bullet contact. It leaves no persistent
stain, adds no light, and does not reveal an occluded target. The existing center marker and
first-person muzzle flash are unchanged. Disconnect and room entry immediately clear any old
spatter. No change to damage, simulation, or networking.
