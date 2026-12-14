# Remote stance timing and the rewind anchor

Open parity finding for rows 1.73, E23 and E24, recorded 2026-12-14. Keep the client-only stance change parked. This does not explain the reported running jumpiness and does not change the hit path, root motion or global timing.

## Reference source, not stock binary proof

- [ReHLDS `SV_ApplyAdjustedPositions` and `SV_SetupMove`](https://raw.githubusercontent.com/rehlds/ReHLDS/8305936010ccd038af7665a17527df5c53965f58/rehlds/engine/sv_user.cpp), lines 1326-1404: interpolate the sent entity origin, copy it into the live edict and relink. This path does not assign a historical duck flag, hull extent, animation sequence, frame, gait or angles.
- [ReHLDS player studio trace](https://raw.githubusercontent.com/rehlds/ReHLDS/8305936010ccd038af7665a17527df5c53965f58/rehlds/engine/r_studio.cpp), lines 850-874: use that relocated origin and the live edict's frame, sequence and derived trace pose.
- The 6:26 PM fidelity review also found network animation fields and sequence blending in the available game/client source. Neither establishes exactly when the stock client renders the new stance relative to its delayed root. A stock capture is still required; do not infer a historical stance latch from these sources.

## Replica observations

- The matched local render on base `5a70a23b` holds camera, root and yaw fixed. The current body-height rule uses the newest stance. A scratch rule that holds stance until its snapshot tick switches late relative to that rule in both directions. This is a rendered replica comparison, not stock timing. The interpolator's returned state is the newer bracket during interpolation, so using it as-is would not define stance at the rendered tick either.
- In a local seeded replica shot with a view tick eight ticks old and aim at feet +58 units, the target that was standing and is now crouched went 100 to 100 HP; the target that was crouched and is now standing went 100 to 89 HP from a chest hit. Both shots spent one round. Stable standing hit and stable crouch missed. These conditions discriminate live versus historical stance on the replica; they do not predict the result of the same shot in stock.

## Anchor discriminator for a future stock comparison

ReHLDS rewinds the recorded hull-center origin while retaining the live pose. The replica rewinds historical feet (`Game.bodies`), then uses live stance to derive the center for the studio trace (`damage.ts`, standing +36 units, crouched +18). With feet fixed, historical stand to live crouch therefore places the replica center **18 units lower** than historical center plus live pose would. Historical crouch to live stand places it **18 units higher**. It is a separate distinction from whether the pose itself rewinds.

Capture stock crouch and stand separately, with stable stance and zero-rewind controls, on a fixed floor and then a moving path. Record the settled hull flip, command and packet times, sent center, actual rewind center and live studio pose, alongside the last pre-flip and first post-flip rendered frames. Pair interior and upper-edge rays that discriminate the two anchors; record shot acceptance, ammo, hit/miss and hitgroup. Do not infer the anchor from HP alone. Preserve the cap, spawn/death/teleport behavior, prediction and the current 100 ms presentation buffer when narrowing the probe. This note does not authorize a behavior change.
