# 011 Sims eval: learned policies in real multiplayer, on both games

Status: draft (PR1: contract only). Owner: sims-eval lane.

## Goal
Pit learned policies against each other in full multiplayer matches, on this replica and on the stock reference
server, with the same weights, seeds and observation contract. The primary output is parity divergence: outcome
distributions that differ between the two games point at a fidelity gap. Match logs are a secondary output.

Policies are small MLPs (tens of KB) that run per decision step. They are not bots: they see only what a player may
see and emit only the inputs a human client sends. There is no buy action on either side.

## Observation contract (frozen at OBS_VERSION 1)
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
Any change bumps OBS_VERSION and needs judge sign-off. Both adapters must pass the same fixture tests.

Loadout: a gated test-only give-weapon hook is approved (env-gated, hard-disabled in production). The same weapon-id
list must be accepted on both sides and one loadout is pinned per batch config.

## Action contract
The inputs of the room protocol `Cmd`: forward, side, jump, duck, walk, yaw, pitch, fire, reload, scope, slot (0..3).
Decision rate 25 Hz (every 4th tick of 100 Hz), 4 cmds per message so the 60 msgs/s guard is never hit. 25 Hz approved by the judge.

## Metrics (frozen a priori)
Round win rate by side (flag over 2 points on a 5k-round cell). Medians and means, flag over 10%: time to first
contact, 2D engagement distance at kill, shots to kill per engagement, K/D per policy, round length, mean speed while
alive. Hitgroup share: flag any group off by over 2 points. Samples: 1k rounds for shape metrics, 5k for win-rate
cells. Per-match aggregates only (2 to 10 KB); raw per-tick logs only for flagged matches. Exceedances go to the judge
as fidelity findings with both distributions attached. These move only on new evidence with judge sign-off.

## Known limits
- The stock server is not seeded-deterministic: compare at distribution level, not match by match.
- A policy trained on the replica biases divergence toward zero; cross-play comes later.
- The stock server runs in real time, so volume is gigabytes of aggregates, not petabytes.

## Plan
PR1 this contract and gating tests. PR2 headless real-socket client and orchestrator. PR3 opt-in lockstep tick mode (env-gated, test-only, changes pacing only, never tick semantics).
PR4 logger and exceedance checks. PR5 policy runner and a scripted baseline.
