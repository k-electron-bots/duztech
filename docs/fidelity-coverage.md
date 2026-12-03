# Fidelity coverage map

Standing audit (owner directive, 2026-12-03): reproduce every aspect of the
reference game's behavior on the reference arena, apart from the blocky
graphics. Sources of truth, in order: the private differential harness on the
stock reference server (VERIFIED), the published reverse-engineered server
sources ([R] until harness-confirmed), then recall (never shipped silently).

Status key:
- VERIFIED - harness-measured and matching in the sim (replay tests pin it).
- [R] - source-extracted or recalled; ported or carried, not harness-measured.
- MISMATCH - measured difference; ticketed.
- DEVIATION - known difference, accepted (owner decision or scope call).
- UNEXAMINED - no measurement or source pass yet.
- PARKED - owner deferred (no cycles spent).

Primary record: ADR 0004 (fidelity ledger) holds the per-measurement detail;
this map is the system-level index. Gaps feed the issue tracker in priority
order (see "Gap queue" at the bottom).

## 1. Weapon cores (per weapon: damage, rangeMod, armor ratio, cycle, clip,
   reload, maxspeed, spread model, accuracy update, kick/punch + decay,
   secondary mode, penetration spec)

| Weapon | Status | Notes |
| --- | --- | --- |
| glock (Red spawn pistol) | VERIFIED | 2a: fire interval, zero punch, damage at 3 distances, spread model + accuracy mechanism tick-for-tick, bullet RNG algorithm. Hit-group multipliers pinned (#1). |
| USP (Blue spawn pistol) | VERIFIED core | 2c: damage both modes, rangeMod, cycle, silencer 3.0s, accuracy model, punch, reload 2.7s. [R]: silenced move 0.25 / silenced air 1.3 spread factors, maxspeed 250 (unmeasurable on rig). |
| M4A1 | VERIFIED core | 2b: damage 32, silencer 2.0s (33 silenced), accuracy cubic-cap model, all four KickBack sets + branch order, reload 3.05s, cycle 9f. rangeMod 0.97 bracketed, not exact-fit. [R]: maxspeed 230 (unmeasurable on rig). |
| AWP | VERIFIED core | 2b: damage 115, rangeMod 0.99, cycle 146f, reload 2.5s, zoom FOV cycle + auto-rezoom-to-held, scoped/unscoped spread constants, flat punch 2.0, maxspeed 210/150 zoomed. |
| 20 other firearms | PARKED | owner decision: measurement tables stay in code, no cycles spent. |
| knife | PARKED | owner decision (spec 003). |

Cross-weapon:
- Bullet RNG (seed table, U_Srand, 4 slots per bullet): VERIFIED on glock;
  shared code path serves all ported guns. Shotgun pellet seeding UNVERIFIED
  (parked with shotguns).
- Global punch decay (10 + len*0.5)/s per frame: VERIFIED (4-decimal replay).
- Shot blocks secondary timer (M4A1/AWP only): VERIFIED (source + rig).
- Per-weapon armor ratios: [R] (USP/M4A1/AWP values source-extracted; armor
  math shape VERIFIED via the glock and M4A1 armored replays).
- Deploy/switch times: UNEXAMINED per weapon (rig shows ~260-frame deploy
  cost at run start; no per-weapon table recorded).
- Reserve ammo counts: [R] (rig is fed 250; reference per-ammo maxima not
  ported).
- Death weapon drop behavior: UNEXAMINED.

## 2. Wall penetration (slice 2f, merged)

- Penetration counts AWP 3 / M4A1 2 / USP 1 / glock 1: VERIFIED.
- Per-segment int-truncated damage chain (int per travel segment, int per
  surface transition, hit-group last): VERIFIED (32>31>15>14, both walls).
- Material damage modifiers: concrete-type 0.5 VERIFIED on two arena walls;
  full reference table ported, all non-concrete rows [R] (no non-0.5 fight
  line exists on this map).
- Ammo penetration power/distance budget: 5.56mm jump-8 VERIFIED; the 35/4000
  and other ammo values [R]; budget-charging rule [R] (pinned by unit test).
- DEVIATION: bullets do not penetrate player bodies (first player on the ray
  takes the hit). Not ported.
- Only the 4 perfected weapons penetrate; others stop at the first wall
  (consistent with PARKED status).

## 3. Movement and physics constants

- VERIFIED: ground accel/friction (stop 75, friction 4), gravity 800, jump
  launch 268.32, air accel wishspeed 30 cap, post-jump slowdown timer
  (1315.789ms, 1 - t*0.00019), mega-bunny cap (1.2x in, 0.8x out), walk-key
  0.52 scaling, command magnitude clamp, stairs on real hulls (+32/+16/+16),
  duck state machine (0.42s timer, 18u snaps), duck view smoothstep + eye
  heights 53/30, air duck +/-18, edge friction 2x with 16u lead.
- [R]: edge-friction probe depth 34; ducked edge probe (source reading only).
- UNVERIFIED: duck-walk off a ledge, blocked unduck under a low ceiling,
  edge friction at other speeds/angles; walk-key diagonal client shaping [R].
- DEVIATION (scope): general slope physics out of scope (replay stops before
  the slope slide); water trench non-solid, no swim physics.
- Tick 100 Hz: VERIFIED match, approved. Snapshots 20 Hz, lag-comp window 16
  ticks: DEVIATION (netcode shape, approved).

## 4. Damage, armor, hitboxes

- VERIFIED: floor placement (after range scaling, before hit-group mult);
  head x4 (glock, AK-class, M4A1); glock stomach/legs multipliers (#1);
  origin-to-origin distance basis; armor absorb shape (0.5 loss split).
- [R]: hitbox dimensions (source-extracted sizes; multipliers verified but
  box geometry not re-measured); per-weapon armor ratios (see 1).
- UNEXAMINED: fall damage; player-vs-player body collision (the reference's
  player clip rules); friendly fire (no team damage rules examined).

## 5. Match flow, scoring, teams

- DEVIATION (owner): frag-limit 30 + 3s respawn instead of round play; no
  bomb, no economy, no buy menu; manual team picker, bots optional 0-6 per
  team, match gated on both teams non-empty.
- [R]: freeze time 3s (recalled default; never measured on the reference
  server).
- Teams/layout: VERIFIED (Red east / Blue west per the reference spawn
  entity classes; team-correct spawn pistols).
- UNEXAMINED: scoring details beyond frags (assists, team score semantics
  vs the reference's deathmatch/round scoring); win/loss ceremony; suicide
  and team-kill scoring; disconnect handling of held pickups.
- Pickup respawn timing: [R] (rules.pickupRespawnSeconds, not measured).

## 6. Bots

- The reference server ships no bots; the sim's bots are a product feature.
  Bot movement runs on the same VERIFIED physics; bot aim/fire behavior is
  product tuning, not fidelity surface. No fidelity gaps tracked.

## 7. Grenades, knife, spectating, sound, visuals

- Grenades (HE/flash/smoke): PARKED (owner).
- Knife: PARKED (owner).
- Spectating/observer modes: UNEXAMINED (no spectator path in the sim).
- Sound: DEVIATION (none, phase 1).
- Visuals (textures, decals, lightmaps, viewmodel): DEVIATION by design
  (blocky graphics are the explicit exception).

## 8. Client/input surface

- VERIFIED: camera punch equals sim tickGun (2h): signed yaw, multi-tick
  decay, clamps.
- [R]: zoom sensitivity ratio (client uses 0.4 under scope; the reference's
  zoom_sensitivity_ratio default is recalled, not measured).
- MISMATCH ticketed: frame-polled input drops short clicks at low fps
  (#13, latch edges, low priority).
- Desktop-only product call (owner, 2026-12-03): phone viewport out of
  scope; #14 closed not-planned.

## 9. Visibility and scale (owner directive 2026-12-03)

Every visibility and scale value must come from the reference itself: FOV and
aspect handling, view distance/fog/clipping, viewmodel size and position per
weapon, player model and hitbox dimensions, prop and map geometry scale.
Nothing eyeballed. Values not yet sourced are tagged INTERPRETATION so they
can be found and replaced.

- FOV/aspect: UNEXAMINED (client renders with its own default; INTERPRETATION).
- View distance/fog/clipping: UNEXAMINED (the arena is small; no far plane
  issue observed; INTERPRETATION).
- Viewmodel size/position: DEVIATION by design (no viewmodels; blocky
  graphics exception).
- Player model + hitbox dimensions: hitbox geometry [R] (source-extracted);
  player render is a block (graphics exception); collision hull VERIFIED via
  the movement replays.
- Map/prop geometry scale: VERIFIED (BSP decompile cross-checked three ways;
  corridor tracelines agree with the reference server to the unit).

## 10. Damage victim effects

Spec: docs/fidelity/damage-victim-effects.md.
- Flinch: VERIFIED mechanism (chest, rig) + [R] constants per hitgroup; sim
  does nothing on being shot - MISMATCH, ticketed.
- Drowning: [R] spec recorded; deliberately not ported (no water volumes).

## Audit working agreements (owner directive chain, 2026-12-03)

- Output format: per-system requirements/constraints specs under
  docs/fidelity/, written for our TypeScript sim and architecture - not C++
  transliterations. This map stays the index.
- Faithful without bloat: implement only player-experiencable behavior;
  binary behavior with no player-visible effect is noted deliberately-not-
  ported, never cargo-culted.
- Open decisions (fidelity tradeoffs, not-ported calls, scope choices) go to
  the standing judge agent via main: decision, context, options,
  recommendation, facts pre-looked-up. Engineering execution stays ours.

## Gap queue (tickets filed in this order)

1. Flinch MISMATCH - sim applies no view punch to damage victims; spec in
   docs/fidelity/damage-victim-effects.md section 1 (ticket filed).
2. Per-weapon armor ratios [R] - harness-measurable with an armored target.
3. Freeze time [R] - one harness run with a round start.
4. Reserve ammo maxima [R] - source pass + one rig readout.
5. Fall damage UNEXAMINED - one drop-run set at several heights.
6. Player-vs-player collision rules UNEXAMINED - two-bot push test.
7. Deploy/switch times UNEXAMINED - rig readout per perfected weapon.
8. Pickup respawn timing [R] - one timed pickup run.
9. Zoom sensitivity ratio [R] - client-side, cheap rig probe.
10. USP silenced move/air spread [R] - low value (source-read already).
11. Weapon maxspeeds (USP 250 / M4A1 230) [R] - not measurable on the rig;
    recorded mechanism; accept [R] unless a normal-client rig appears.
12. Player-body bullet penetration DEVIATION - owner call whether to port.
13. Spectating UNEXAMINED
14. Visibility/scale sourcing (section 9) - FOV/aspect first, then view
   distance/clipping; replace INTERPRETATION rows with sourced values. - owner call whether in product scope.
