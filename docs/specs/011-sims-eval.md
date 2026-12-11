# 011 Sims eval: learned policies in real multiplayer, on both games

Status: draft (PR1: contract only). Owner: sims-eval lane.

## Goal
Pit learned policies against each other in full multiplayer matches, on this replica and on the stock reference
server, with the same weights, seeds and observation contract. The primary output is parity divergence: outcome
distributions that differ between the two games point at a fidelity gap. Match logs are a secondary output.

Policies are small MLPs (tens of KB) that run per decision step. They are not bots: they see only what a player may
see and emit only the inputs a human client sends. There is no buy action on either side.

## Observation contract (current version OBS_VERSION 4; the eval drive's pin stays 3 per spec 012 until the v4 weights artifact lands)
Implemented once in `packages/evals/src/obs.ts`, fed by per-game adapters through a neutral `WorldView`.
- Own state: always.
- Enemies: view frustum (about 100 degrees horizontal on a 4:3 view) and current line of sight to the head, chest or
  feet (sample heights from the published reverse-engineered bot vision: head, chest at the player origin, feet; standing 61/36/2, ducked 43/18/4 above the feet). No memory of past sightings in v1. Dead players are never listed. A hidden enemy leaves no id, position or
  count (test: no-leak).
- Teammates: same sight rule, plus the radar list the adapter supplies (stock radar rules).
- Sounds: enemy sources only, as events with type and the TRUE source position (no hearing-error model). Ranges:
  unsilenced shots map-wide on the arena; footsteps 1250 [R]; silenced shots 500 [U] (a rig capture can tighten it);
  quiet group (reload start, dry click, zoom toggle, landing with fall damage of at least 1) 1100 [R].
- Round: frozen flag and ticks since live.
- Visibility source is native per game: sim map geometry on the replica (`rayVisibility`), the stock engine's own
  visibility on the reference side. Never gate one game with the other's geometry, or map mismatches get hidden
  instead of measured. The semantics around it (field set, cone, ranges) are the one shared function.
Range boundaries are inclusive (distance <= range), like the room's footstep range.
Version 2 adds exactly three terrain scalars (judge ruling after the dry run showed every death was a water or fall
death): `selfWater` (water level 0..3 at the agent's feet, divided by 3), `aheadWater` (same level at a probe 40u
ahead along the view yaw, pitch ignored, same height and duck state), `aheadDrop` ((own floor z minus probe floor z)
/ 100, clamped to [-1, 1], positive means the floor falls away). Floor z is the first surface met by a ray straight
down from 18u above the feet, up to 1000u. No hit: own floor falls back to the feet z, the probe floor to own floor
minus 1000 (a void gives 1). A probe start inside solid reads as floor = start height. The probe is fixed, with no
configuration. Each game supplies native traces (replica: the movement code's water probe and the map ray;
reference: the engine's waterlevel and floor trace). The shared fixture is `test/terrain-fixture.ts`: the replica
test pins it, and the reference adapter must reproduce the same scalars at the same coordinates. A mismatch is a map
geometry finding for the judge. Features grow from 48 to 51, so older weights are void and models are retrained.

Version 3 (judge ruling after the drowning diagnosis: every drowning happened on the rim while strafing or walking
backward, which a forward-only probe cannot see) replaces `aheadDrop` with `dropF`, `dropR`, `dropB`, `dropL`. Each is
the v2 `aheadDrop` computation (same step 18, reach 1000, scale 100, clamp [-1, 1], same fallbacks) at a probe 40u from
the feet at view yaw +0 (F), -90 (R), +180 (B) and +90 (L); pitch is ignored. `selfWater` and `aheadWater` are
unchanged (forward-only water probe). Terrain is now six scalars (selfWater, aheadWater, dropF, dropR, dropB, dropL),
so features grow from 51 to 54, v2 weights are void and models are retrained from scratch. Native traces on both
sides. The fixture adds rim cases at the ledge edge (x -1920, y -500) at yaws 0, 90, 180 and 270 plus one diagonal
(yaw 45); each pins all four drop scalars, so a probe that is dropped or mis-rotated fails them.

Version 4 (judge ruling after the bc-v2 diagnosis: cloned policies never learned the aim-then-fire coupling
from cartesian fwd/right - the teacher fires at a 2.4 degree median bearing error while the best clone fires
at 65-123 degrees, and the capacity dose-response ([64] 1/5 -> [128]/[64,64] 2/5 seeds with a gun kill)
proved the net can consume more signal) adds exactly two angular-error scalars for the NEAREST enemy, in the
same byDist ordering the enemy blocks use. Both derive from the eye-frame components already computed for
that enemy's block, so no new traces are needed on either side:
- `aimYaw` = atan2(right, fwd) / PI: the horizontal bearing error in half-turns, range [-1, 1] (0 = dead
  ahead, positive = enemy to the right).
- `aimPitch` = atan2(up, hypot(fwd, right)) / (PI / 2): the vertical error in quarter-turns, range [-1, 1]
  (positive = above the crosshair).
With no visible enemy both are 0. The pair appends after the terrain block, so every existing index is
unchanged and features grow from 54 to 56. OBS_VERSION bumps to 4; v3 weights are void and models are
retrained from scratch (the raw recorded states are obs-version-independent, so the same frozen recordings
regenerate). The eval-drive pin (spec 012) stays 3 until the v4 weights artifact PR bumps it.
Conformance vectors (an enemy block with these eye-frame components must produce exactly these scalars):
- fwd 100, right 100, up 50 -> aimYaw 0.25, aimPitch 0.21634689593878545.
- fwd -50, right 25, up -25 -> aimYaw 0.8524163823495667, aimPitch -0.26772047280123.
- fwd 300, right -400, up 0 -> aimYaw -0.2951672353008665, aimPitch 0.
- No visible enemy -> 0, 0.

Any change bumps OBS_VERSION and needs judge sign-off. Both adapters must pass the same fixture tests.

Loadout: a gated test-only give-weapon hook is approved (env-gated, hard-disabled in production). The same weapon-id
list must be accepted on both sides and one loadout is pinned per batch config.

## Action contract
The inputs of the room protocol `Cmd`: forward, side, jump, duck, walk, yaw, pitch, fire, reload, scope, slot (0..3).
Decision rate 20 Hz, judge approved: the server sends a snapshot every 5th tick, so an agent decides once per
snapshot and sends 5 cmds (one per tick) per message. The reference side drives at the same 20 Hz from
equivalent snapshot-rate observations. (An earlier draft said 25 Hz with 4 cmds per message; that cadence cannot be
reached from observations and is withdrawn.)

## Lockstep pacing (test-only)
`startServer(port, { lockstep: true })` hands the clock to the caller (`step(n)` runs n ordinary 100 Hz ticks). It is
refused unless `DUZ_TEST_LOCKSTEP=1`, off by default. It changes pacing only. Two side effects of having no wall clock,
both stated: the room clock is virtual (10 ms per tick, so RTT-based lag compensation sees a zero-latency network), and
the per-socket flood guard is off. Agents sync with a ping echo, so every cmd batch is read before the next step.
Measured: 12 agents, 3000 ticks in about 2 s (about 15x real time), and two runs end in the identical state.

## Metrics (frozen a priori)
Round win rate by side (flag over 2 points on a 5k-round cell). Medians and means, flag over 10%: time to first
contact, 2D engagement distance at kill, shots to kill per engagement, K/D per policy, round length, mean speed while
alive. Hitgroup share: flag any group off by over 2 points. Samples: 1k rounds for shape metrics, 5k for win-rate
cells. Per-match aggregates only (2 to 10 KB); raw per-tick logs only for flagged matches. Exceedances go to the judge
as fidelity findings with both distributions attached. These move only on new evidence with judge sign-off.

Definitions. Shots to kill is the number of shots the killer fired between their previous kill (or the round start)
and this kill; it is the same on both sides, not a per-engagement count. A suicide or world death counts as a death
(and in `selfDeaths`), never as a kill, and resets the dead agent's own shot counter.

## Known limits
- The stock server is not seeded-deterministic: compare at distribution level, not match by match.
- A policy trained on the replica biases divergence toward zero; cross-play comes later.
- With no scenario entities on the arena, a round ends only on elimination on both games (ledger row 1.46, verified: the reference timer check only re-arms the clock in 60 s steps). So a match of passive agents never ends a round. Bound every match by ticks or wall time (`maxTicks`, `playMs`); the aggregate reports the unfinished round as `openRoundTicks`, and it is not a round sample.
- The stock server runs in real time, so volume is gigabytes of aggregates, not petabytes.

## Plan
PR1 this contract and gating tests. PR2 headless real-socket client and orchestrator. PR3 opt-in lockstep tick mode.
PR4 logger and exceedance checks. PR5 policy runner. PR6 test-only bot recorder and behavior-cloning trainer.
Then: replica-only dry run, rig live mode (waits on the measurement lane).
