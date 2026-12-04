# Fidelity coverage map

Exhaustive-by-construction audit of the replica against the reference arena and
the reference server binary. Systems are enumerated from the reference outward
(published reverse-engineered server sources, the movement-physics source, and
the arena map data), not from noticed differences. An UNCHECKED row is a gap by
definition: nothing is assumed fine until it is checked.

## Status legend

| Status | Meaning |
| --- | --- |
| VERIFIED | Measured on the private reference-rig harness and matched in the replica (numbers in `docs/adr/0004-fidelity-ledger.md`) |
| [R] | Read from published reverse-engineered server sources; spec written; not yet harness-verified |
| GAP | Checked, deviation found, ticket filed |
| UNCHECKED | Not yet checked. A gap until checked |
| DNP | Deliberately not ported: judged to have no player-perceivable effect or parked by directive |
| OOS | Out of current product scope (guns-only arena directive) |


## Standing conditions (judge)

1. Spread and recoil stay explicitly listed in the tier-A weapons set (they
   are; the rig logs per-shot traces and per-frame punch).
2. At each milestone (at least weekly): rerun the three-list enumeration
   against the repo; any gap found by differential tests means the list was
   incomplete - add the row and note how it was missed. Keep the verified
   percentage visible in the changelog (currently 19%, 24/124).

## Verification oracle per row

Tier ladder, strongest first:

- **A (VERIFIED)**: differential rig measurement. Scripted inputs on the stock
  reference server (plugin logs per-frame state to CSV) replayed against the
  replica sim; series diffed. Oracle = reference server binary behavior on the
  arena map. VERIFIED is only ever tier A.
- **B ([R])**: constants and mechanisms read from published reverse-engineered
  server sources or the public engine SDK. Lower tier; never called verified.
- **C (binary disassembly)**: reserved for rows with no A/B oracle. Not yet used.

Every row's status encodes its tier. Numbers from tiers B/C are reported as
UNVERIFIED until a tier-A measurement lands.

Rows with NO practical oracle (candidates for an explicit accept-as-unknown
call, never silent fixes):

- Renderer-side FOV/aspect (1.57): the renderer is not in the public sources
  and the server-side rig cannot produce client pixels. Recorded chosen value:
  default_fov 90, horizontal-plus aspect [R]; accept-as-unknown with reason.
  (View distance and fog DO have an oracle: the map's worldspawn MaxRange 4096
  and absence of fog entities - row 1.64 is CHECKED, not no-oracle.)
- Sound attenuation / occlusion curves (1.96-1.97): measurable only on a
  client; A/B demo capture is the practical oracle (weak).
- Netcode rows (1.71-1.73, 1.93, 1.95): the oracle exists (reference netplay)
  but the parity TARGET is a product decision because the architectures
  differ. Decision first, measurement second.

## Differential-testing methodology

Where behavior is input-driven and deterministic, the same scripted input
sequence is run on the reference rig (server plugin logging per-frame state to
CSV) and on the replica sim, and the state series are diffed. This is how the
weapon cores, accuracy models, wall-penetration, stairs, spawns, and flinch
were verified, and it extends to the remaining measurable systems (freeze
time, respawn timing, pickup respawn, fall damage, deploy times). Sound and
visual systems use manual A/B capture instead. Netcode behavior is
architecture-dependent and tagged INTERPRETATION: the replica is a
server-authoritative TS sim, not a transliteration.

---

## Work queue (ranked 2026-12-03, orchestrator)

Gameplay-impact order: gunplay/movement rig work first, then sim-verification
requests, then visual/audio styling (judge/Karim, one at a time with a
recommendation). 18 UNCHECKED + 2 GAP + 21 mixed rows sorted:

### Tier 1 - rig-measurable, gunplay (orchestrator rig queue, in order)
1. **1.34a** Close target just past a penetrated wall's exit (<19u) - replica predicts finalDist 0 (no range falloff on the final segment); rig run on the sandbag corridor, long post-exit distance for distinguishing power.
2. ~~**1.84** Dropped weapon on death + pickup rules~~ DONE (rig attempt 2026-12-03): death-drop unobservable on fake clients; stays [R]-only, harness limitation recorded on the row.
3. **1.27** Dry-fire residue - reload-suppression rig-verified; click lock 0 [R] residue only.
4. ~~**1.106** Bullets through the water surface~~ DONE 2026-12-03: VERIFIED transparent both directions (exact dry-law D-rows), port matches, no ticket.
5. **Enumeration additions 1.117-1.140** (second pass 2026-12-03 PM): rig-measurable subset joins this queue behind the in-flight accuracy campaign - 1.147 recoil tables (renumbered off the #92 block's UMP 1.117), 1.118 pen power, 1.121 armoury swap, 1.122 accuracy lifecycle (rest), 1.130 tagging, 1.131 duck under ceiling, 1.132 clipvelocity slide, 1.133/1.134 overlap + head-standing. Map-data oracles (1.123 spawn angles) need no rig.

### Tier 2 - rig-measurable, movement/world
5. **1.7** Edge-friction 34u probe depth ([R] residue; multiplier VERIFIED).
6. **1.76** Slope sliding - GAP retracted, row reads N/A as filed; confirm no playable slope exists (arena is flat + stairs) and close.

### Tier 3 - independent verification of ported sim behavior (implementer replay/trace tests, orchestrator reviews)
6. **1.41** Damage-direction HUD (#56) - sim side; HUD art stays [U] (judge).
7. **1.50** Kill feed / scoring HUD (#57) - scoring events; HUD look [U].
8. **1.51** Footstep gameplay part (#60) - step events; samples stay [U].
9. **1.59** View bob formula (#62) - ported formula; cvar feel [U].
10. **1.28** Crosshair spread feedback - accuracy value rig-readable (m_flAccuracy dump); pixel curve [U] visual.
11. **1.71** Tick rate [R] residue (stock default) - document-only.

### Tier 4 - visual/audio styling and samples (judge or Karim, one at a time)
12. **1.92** Radar - with Karim already (decision pending).
13. **1.58** Viewmodel size/position - accept-as-unknown, A/B pending.
14. **1.89** Death cam feel ([R] behavior done).
15. **1.90** Screen flash/shake look ([R] trigger done).
16. **1.60a** Viewmodel fire/draw/reload/bolt shapes.
17. **1.60** Muzzle flash look ([R] intensities done).
18. **1.61** Tracers (ticketed #53).
19. **1.67** Crosshair style (ported #53; style [U]).
20. **1.91** Shell ejection casing look ([R] timing done).
21. **1.42** Hit/kill confirmation samples.
22. **1.43** Blood/impact decal look (judge accepted accept-as-unknown Dec 3 - confirm closure).
23. **1.52** Weapon fire sample set (placeholders).
24. **1.51 samples** Per-surface footstep samples (placeholders).

### Recorded closed / not rows to work
- **1.103** Reserve-mag harness artifact - GAP by rig limitation, judge-recorded Dec 3.
- **1.76** see tier 2 (close after slope census).
- Drowning port gap = ticket #77 (1.12 row VERIFIED on the reference side).

## List 1 - engine / server-side subsystems

### Movement (movement-physics source)

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.105 | Map collision fidelity (world BSP vs replica) | VERIFIED (structural audit 2026-12-03) | arena-bsp.json is a byte-exact mirror of the reference BSP's collision data: 978 planes, 1531 clipnodes, hull headnodes [0,0,509,1014] and map bounds all identical (lump-level diff, stronger than sampling). The reference map has exactly ONE brush model (worldspawn) - the statue, sandbags, ledges and trim are all worldspawn brushes, so every world collider is covered by the mirror; brush-entity colliders cannot diverge because none exist. arena-boxes.json (165 boxes) carries MATERIAL annotation only (topMat/sideMat for penetration/footsteps), not collision; its per-material accuracy is audited per feature (1.33/1.34, texture census). Two candidate gaps from the 1.48 pickup hunt were resolved as non-gaps: the east-ledge AWP spot (-992,544) is boxed in by REAL mirrored geometry (ledge roof bottom at z=320, a header beam at torso height y~537..549, a wall at y~632 - all present in both trees, rig DUZSCAN-confirmed), and the mid-map aimline hit at (-2048,y~-472,z~66) was a harness red herring (the aimtrace is a fixed 2000u view-ray probe, not the bullet path; the actual bullet corridor -2048,-432..-900 is clean at all heights, rig-scanned). Remaining exposure: the sim's Bsp walk semantics (plane-type handling) are unit-tested by the implementer, not rig-audited; per-material box annotation is only spot-verified (dirt/concrete/statue/trim rows). |
| 1.106 | Bullets through the water surface | VERIFIED (rig 2026-12-03, water1/2/3) | WATER IS TRANSPARENT TO BULLETS in the reference, both directions. Air-to-water (floating shooter over the channel at (-1792,-500,z0), target submerged at floor -220): D-row 30.9999 hg chest = floor(32 x 0.97^(310/500)) = 31 EXACT dry-law falloff for the 310u path (106u air + 204u water), no water modifier. Underwater shooter (floor -220, waterlevel 3) to a dry bank target: legs D-row 23.2499 = floor(31.06) x 0.75 exact; a second bullet double-hit the stacked hitboxes (player penetration): legs 23.25 then chest 22.00 = per-segment int-truncated chain floor(seg1) 31 -> x0.75 player pass -> floor(seg2 falloff) 22, matching the known player-penetration rule. Crossing the bank BODY (solid AzGrass-top block) is a normal 0.5 dmgMod wall (14 through it, pen model holds). Port: traceShot treats water as non-solid with no damage change = MATCH, no ticket. Map note: the water top is SLOPED near the east bank (engine water-exit effect traces place the surface at about z=-52.6 at x=-1670 vs -64 mid-channel at x=-1792) - a swim-out beach profile; no damage effect, but movement/waterlevel rows assume a flat -64 surface locally at x<=-1792. |
| 1.107 | Per-state spread cones (stand / move / air / silenced / move threshold) | M4A1 + USP + glock + AWP VERIFIED (rig 2026-12-03, acc-* runs); duck [R] harness-limited | METHOD: fake-client bullet RNG is frozen, so every shot uses one constant spread vector d = (-0.481,-0.557) (horizontal,vertical), |d| = 0.737; measured impact tan on a 624-664u west-wall line divided by 0.737 yields the exact cone, verified because deviations scale along d across weapons and states. First-shot cones (shot 1 fires at deploy accuracy, punch-free): M4A1 stand 0.00400 = 0.02x0.2 EXACT; move (>140 u/s) 0.0489-0.0490 = 0.035+0.07x0.2 EXACT at both 147 and 250 u/s (speed-independent above threshold); air (free-fall) 0.1145-0.115 = 0.035+0.4x0.2 EXACT; silenced stand 0.00499 = 0.025x0.2 EXACT; silenced air = unsilenced air 0.115 EXACT. Spaced shots 2-6 all fire at acc 0.3 (stand cone 0.00600 EXACT; move 0.0522 measured twice, source 0.0563, punch-leakage-adjacent but consistent); acc ladder 0.2 first shot / 0.3 through shot 7 / 1.0 stored from post-shot-7 (weapon-pdata dump): model floor(n^3/220)+0.3 cap 1.0, divisor 220 rig-confirmed (floor(216/220)=0 at n=6, floor(343/220)=1 at n=7; 200 ruled out). MOVE THRESHOLD: 84 u/s fires the stand cone, 147 u/s fires the move cone - the >140 u/s gate is correct. USP: stand 0.008 = 0.1x(1-0.92) EXACT, move at 200 u/s 0.0182 = 0.225x0.08 EXACT (ratio 2.28 vs source 2.25), init acc 0.92, decay -0.025/shot (0.92>0.8951>0.8700). Conclusion: the port M4A1 and USP spread models are CORRECT; the earlier move 12.24x vs 9.33x alarm was a rig-reading error (acc 0.2 vs 0.3 mismatch), retracted, no ticket. LIMITATIONS: shot-8 acc-1.0 cones are punch-entangled on this harness (bullets take accumulated view punch in bursts; isolatable later via the logged punch columns against the frozen d vector if wanted). DUCK cones are NOT rig-measurable: fake clients run real player-move (buttons, accel, gravity falls) but jump and duck never engage (IN_JUMP/IN_DUCK dead), and a forced FL_DUCKING flag does NOT change the reference spread - its duck detection is state-based, not flag-based. GLOCK (2026-12-03 PM): stand 0.0103 vs 0.0100 EXACT; move at 200 u/s 0.0168 vs 0.165x0.1=0.0165 EXACT; init acc 0.9 (deploy sets it). AWP (2026-12-03 PM): scoped stand 0.001, unscoped stand 0.081 = 0.001+0.08, scoped fast-move 0.25 (0.251), unscoped fast-move 0.33 (0.331), scoped air 0.85, unscoped air 0.93 - all EXACT vs source. Zoom STATE engages on the rig (spread drops to the scoped cone) but pev fov stays 90 (fake clients do not apply the FOV client message), so zoom FOV numbers stay [R] while scope CONES are rig-verified. Duck rows stay [R] source-read (usp duck 0.08 unsil / 0.125 sil, glock 0.075, awp 0 scoped). K-TABLE CONFLICT RESOLVED (source read 12-03, wpn_usp.cpp/wpn_glock18.cpp): USP SILENCED k = air 1.3 / move 0.25 / duck 0.125 / stand 0.15; USP UNSILENCED k = air 1.2 / move 0.225 / duck 0.08 / stand 0.1 - the rig measured the unsilenced column (stand 0.008 = 0.1x0.08, move 0.018 = 0.225x0.08), and the judges "unsil .15/.25" values were the SILENCED column mislabeled; source agrees with the rig. Pistol move gate is ANY 2D velocity > 0 (no u/s threshold; rifles use >140). USP acc init/max 0.92, min 0.6, recovery (0.3-dt)x0.275. GLOCK semi k = air 1.0 / move 0.165 / duck 0.075 / stand 0.1 cycle 0.2s; burst k = air 1.2 / move 0.185 / duck 0.095 / stand 0.3 cycle 0.5s; acc init/max 0.9, min 0.6, recovery (0.325-dt)x0.275. |
| 1.108 | AK-47 accuracy model (stored m_flAccuracy) | CONSTANTS VERIFIED (rig 2026-12-03), replica ported (#93) | Rig: deploy 0.2 confirmed; post-shot acc 0.35 for n=1..5, 1.25 stored after shot 6 (shot 6 FIRES at 0.35, shot 7+ at the cap); idle-stale confirmed. Divisor 200 is behaviorally invisible at base 0.35 (floor crosses 1 at shot 6 for /200 and /215 alike). Reload reset 0.2 CONFIRMED (rig 2026-12-03 PM, empty-clip auto-reload path: first post-reload shot cone 0.0058 = the deploy cone exactly; the manual reload button never engages on fake clients - rig limitation recorded in 1.122). |
| 1.109 | Galil accuracy model (stored m_flAccuracy) | CONSTANTS VERIFIED (rig 2026-12-03), replica ported (#93) | Rig: deploy 0.2 confirmed; post-shot acc 0.3499 for n=1..5, 1.2499 stored after shot 6 (AK-identical ladder; divisor 200 consistent, 215 indistinguishable at n=6); idle-stale confirmed (post-150f shot cone 0.0472 = stale 1.25, then recompute to 0.35); stand cone ~0.039xacc (0.0078 at 0.2, 0.0134 at 0.35). Reload reset untested (the 1.108 auto-reload path applies). |
| 1.110 | AUG accuracy model (stored m_flAccuracy) | CONSTANTS VERIFIED (rig 2026-12-03), replica ported (#93) | Rig (item=weapon_aug verified in-run, 179 probes): deploy 0.2 confirmed; post-shot acc 0.3000 flat for n=1..5, then 1.0000 stored from post-shot-6 - base 0.3, cap 1.0, NOT the assumed 0.35/1.25. The cap flips one shot earlier than M4A1's (divisor 215 vs 220: floor(216/215)=1). Stand cone = 0.02xacc exact (0.0043 at 0.2, 0.0063 at 0.3). Idle-stale confirmed (post-idle shot fires at the stale 1.0, cone 0.0203). RELOAD RESETS TO 0.0 CONFIRMED (stored acc 0.0000 after reload; first post-reload shot dev 0.135u at 664u = cone ~0.0003, a perfect shot; ladder then restarts at 0.3). |
| 1.111 | SG552 accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: deploy/reload acc 0.2; model constants unstated source-side (confirm). Builder rig-verifies. |
| 1.112 | M249 accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: stored value, deploy/reload 0.2, post-shot min(0.9, floor(n^3/175)+0.4). Builder rig-verifies. |
| 1.113 | MAC10 accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: stored value, deploy/reload 0.15, post-shot min(1.65, floor(n^3/DIV)+0.6); divisor unstated source-side (confirm). Builder rig-verifies. |
| 1.114 | TMP accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: stored value, deploy/reload 0.2, post-shot min(1.4, floor(n^3/DIV)+0.55); divisor unstated source-side (confirm). Builder rig-verifies. |
| 1.115 | MP5 accuracy model (stored m_flAccuracy) | CONSTANTS VERIFIED (rig 2026-12-03), replica pending (#91 SMG family) | Rig: deploy 0.0 confirmed; post-shot ladder n^2/220.1+0.45 matches to 4 decimals for n=1..10; cap 0.75 confirmed. Port still on the legacy placeholder; implementation in the SMG family PR. |
| 1.116 | P90 accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: stored value, deploy/reload 0.2, post-shot quadratic floor(n^2/DIV)+0.45; divisor/cap unstated source-side (confirm). Builder rig-verifies. |
| 1.117 | UMP accuracy model (stored m_flAccuracy) | UNCHECKED (high priority, #91) | Legacy placeholder, UNVERIFIED. Source-read target: stored value, deploy/reload 0, post-shot quadratic floor(n^2/DIV)+0.5; divisor/cap unstated source-side (confirm). Builder rig-verifies. |
| 1.1 | Ground movement: friction, accelerate, maxspeed crop | VERIFIED | ground set (stand/duck/move sequences) |
| 1.2 | Air movement / strafe control (airaccelerate) | VERIFIED | air capture |
| 1.3 | Jump arc and height | VERIFIED | part of air/stand captures |
| 1.4 | Duck / unduck, ducked speed | VERIFIED | duck capture |
| 1.5 | Stairs / step-up (stepsize 18) | VERIFIED | stairs confirmation |
| 1.6 | Gravity | VERIFIED | fall arcs in air captures |
| 1.7 | Edge friction | VERIFIED (multiplier 2, standing 250 u/s run at a lip) / [R] (34u probe depth) | rig edge run: 249.99 -> 223.41 -> 208.54 on the ground at the lip, then air. Port replays it through frame 282 (movement-harness.test.ts:1546). Probe depth is source-read only. |
| 1.8 | Fall damage | VERIFIED (5-point profile) | real-path rig (duzfall: Ham PreThink/PostThink around RunPlayerMove runs the binary's own landing code). Formula dmg = (flFallVelocity - 500) x (100/600) x 1.25 CONFIRMED: 100u drop -> 0 dmg (fv 400 < 500 safe threshold), 159u -> 0 (fv ~504 at/below threshold edge), 200u -> 12.49 (implied fv 559.9), 319u -> 44.16 (fv 712.0), 449u -> 70.83 (fv 840.0), 700u -> 115.83 (fv 1056.0, lethal at 100hp). Implied fv vs free-fall prediction consistently 0.5-1% low (10ms frame quantization). Punch gate fv >= 296, rig-bracketed (row 1.77, #33). Lethal height ~600u at 100hp. REPLICA PORTED, PARTIAL (#21, branch fall-damage-21): land-on-ground only; a water landing still cancels no fall damage (not ported; swim movement itself now exists, #43), and no ladder movement exists yet (open row). FALL_FATAL_VELOCITY is exported but unused. Matches the rig profile within 0.05 hp at all six drop heights (docs/fidelity/fall-damage.md); independent verification pending |
| 1.9 | Waterlevel detection (feet/waist/eyes) | VERIFIED (rig) | Rig (swimA-sink): level 1 when origin z < -28 (feet under surface -64), level 2 when origin z <= -64.00, level 3 when origin z + 17 < -64 (z about -81). Constants posted on ticket #43. Port: GAP (swim lane). |
| 1.10 | Swim movement (view-pitch vertical control, jump-up, sink -60, wishspeed x0.8, water friction/accel) | REPLICA PORTED (#43 swim PR), independent verification pending | Rig: terminal sink -47.99 (0.8 x 60); forward swim plateau 199.99; first accel step +10.0, friction 4%/tick; view pitch 45 down gives |v| 200 along the view (141.4 / -141.4); water jump key: vz 95.99 on the press tick (100 less one tick of friction), no re-boost while held. Full numbers on #43 comment 7387804562. Port: waterlevel from hull-0 point contents (feet+1 / hull centre / eyes), 3D wish along the view pitch, no-input sink 60 (terminal -47.99 = x0.8), wishspeed x0.8, 4%/tick 3D friction, swim accelerate 5, jump = one-time vz 100 impulse on the press edge (the rig decay rules out a per-frame reset), half gravity skipped at waterlevel >= 2 (rig frame 286), all 12 trench acceptance frames within 0.05. Ducked water points (centre 18, eyes centre+12) unverified interpretation; step-up in water not ported (flyMove only). |
| 1.11 | Water-jump-out (climb at banks) | REPLICA PORTED (#43 bank-exit PR), independent verification pending | Rig (swimE-bankup, pitch -20, forward 250 into the east trench wall): at waterlevel 2, about 21u from the wall, waterjump starts: vx = 50 into the wall (source: -50 x wall normal), vz 215.99 held constant (no gravity or friction during the waterjump), ends when waterlevel reaches 0, then normal gravity (-8/tick) with the 50 u/s forward drift until landing. Trigger source: 24u point-hull trace at origin+8 along flat forward hits a near-vertical wall, needs vz >= -180 and no backward motion (pm_shared.cpp:2832-2895). Duration cap 2000 ms (source). The rig never pressed jump on the trigger tick (reference order unmeasured): the replica skips the 100 swim-up impulse when the waterjump triggered that tick so the 225 kick stands. |
| 1.12 | Drowning (air timer + rising damage ticks) | VERIFIED (rig) | Rig 2026-12-03 PM (water channel x[-1920,-1664], surface z=-64, floor z=-256; bot submerged at floor+36 = waterlevel 3): first tick 1168 frames (11.68s) after an exact-frame submersion (teleport-in); the earlier ~12.0s reading (t=6.13->18.15) was wall-clock and is superseded by the exact-frame capture. Ticks every 97-98 frames (0.97s), alternating 97 then 98 from the builder's frame list. Damage ramp EXACT: 3, 4, then 5 steady (D-row predmg 3.0000/4.0000/5.0000; hp cumulative matches 100->97->93->88...). Death at hp -2. SURFACING RECOVERY VERIFIED: ticks stop immediately on leaving water; after 18s out, re-submersion starts a fresh full air window (1168 frames again) and the ramp RESETS to 3,4,5. Air refill rate between instant and 18s unmeasured (port refills instantly on surfacing, source-consistent). REPLICA PORTED (#77): 1168-frame (11.68s) air window from waterlevel 3, then ticks at 97/98-frame alternating gaps, ramp 3/4/5 steady, dead health clamped at 0 like fall and bullet deaths (the rig's -2 is a reference-side, HUD-hidden reading), no flinch/punch, armor bypassed (never routed through damage()), world-death frags -1 like a fall. OPEN: the client has no drown-damage feedback yet (no sound, no screen effect); the death shows in the kill feed via weapon 'drown'. Independent verification pending. |
| 1.13 | Ladders | DNP | no ladder entity or ladder texture exists in the arena map data |
| 1.15 | Spectator movement | [R] | Spectate when dead matches the reference behavior (source-read, chase/free modes). Not a product ruling by Karim. |
| 1.74 | Duck-jump | VERIFIED | rig (walkduck): ducked jump = same ~268 u/s takeoff, ~45u rise from ducked origin, hull unducks mid-air (lands standing) |
| 1.75 | Crouch transition + hull change (standing 72u / ducked 36u) | [R] | hull dims source-read; duck view-drop and origin shift (-28 -> -46) observed on rig (walkduck capture); collision behavior unchecked |
| 1.76 | Slope sliding | N/A as filed (earlier GAP retracted) | The edge-run divergence I filed as a slope was the water trench: rig log with pev_waterlevel/watertype (swim1-20261203.csv) shows waterlevel 1 from ~f262, 2 at f286 (hull centre z -65.2), 3 at f294, watertype -3. The slow-down and easing vz are water physics, tracked under 1.10-1.12 (swim lane, ticket #43). Implementer reports no sloped planes in the arena BSP; I have not independently scanned for slopes, so row is open only if a slope exists elsewhere. |
| 1.77 | Landing effects (view punch / speed penalty / landing sound) | VERIFIED | rig (fall464/fall700): landing punch = ROLL = impact-fv x 0.013 EXACT (10.712 @ fv824, 13.728 @ fv1056); decay per frame EXACT (10 + 0.5 x len) x frametime over 40 frames; NO cap <=13.7; punch.x = 0 (roll only); GATE rig-bracketed (288, 296] - fv >= 296 fires (8.0 u/s vz quantum); source's 250 does NOT reproduce; no speed penalty; sound = client row. REPLICA PORTED (#23; gate corrected to fv >= 296 in #33): view punch as ROLL (judge: source+rig say roll, first port used pitch), value matches the rig capture, shared verified decay, lean direction unverified (docs/fidelity/landing-punch.md); independent verification pending |
| 1.78 | Walk-key slow + silent movement | VERIFIED | mechanism = client input scaling 0.52 (cl_movespeedkey [R]): rig plateau 129.99 u/s at 0.52x250 input; IN_RUN button alone produces no movement (rig). Footstep audibility = sound row |
| 1.79 | Jump speed cap / bhop emergence | VERIFIED | rig bhop sweep (2g-bhop350b/311/458): above 1.2 x maxspeed (300) a jump rescales horizontal speed by 0.8 x cap/speed, so post-clamp speed is 240.0 (entry 311 -> 239.97, 442.36 -> 239.99); entry 232.69 untouched; landing slowdown timer (fuser2 1315.789) verified. Port: MEGA_BUNNY_* constants (movement.ts:415) with replay tests in movement-harness.test.ts (BHOP_350B, BHOP_311). |

### Weapons (arena loadout: sidearm + M4A1 + AWP ground pickups)

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.16 | Sidearm core (damage, accuracy, rate, reload, ammo) | VERIFIED | cycle-2 cores |
| 1.17 | Sidearm burst-fire mode | OPEN (replica ported #22; semi cycle bracket unresolved) | reference side VERIFIED (glockburst rig): attack2 toggles burst; one press = 3 rounds fired 10ms apart on the binary (source says 0.1s spacing - DIVERGENCE, binary wins); BURST REFIRE GATE ~0.5s rig-bracketed (0.43, 0.52]s (blocked 0.21/0.43s, fired 0.52/0.92s); semi mode fires on press EDGE only (no hold autorefire); SEMI CYCLE = 0.15s VERIFIED: rig shots land exactly on a 15-frame cycle once the rig's attack-edge grid is accounted for (rig injects attack on odd absolute frames only: a 15-frame cycle from an odd-frame shot yields next-edge at +17 = the old 17-tick captures; on 2-frame edge grids it yields 16 = all A5-hold runs; cycle 16 would give 16-spacing in the odd-grid captures, never observed). Sources agree: 0.2 - 0.05 = 0.15s. REPLICA PORTED #22/PR #27 |
| 1.18 | Sidearm silencer toggle (incl. bit flips at toggle start) | VERIFIED | |
| 1.19 | M4A1 core (damage, accuracy incl. shot-after-shot model, rate, reload) | VERIFIED (rig) / source-read, rig-consistent (mechanics) | Accuracy is the stored-value model (#90): Deploy/Reload write the base, each shot replaces it post-fire from the post-increment integer counter, trigger release clamps the counter to 15, idle decays only the counter; reload gated behind the attack cycle. Stock (non-REGAMEDLL_FIXES) source reads; rig-verified per-shot series 2026-12-03. |
| 1.20 | M4A1 silencer toggle | VERIFIED | reference measured (toggle 2.0s, silenced dmg 33 / rangeMod 0.95) and ported (weapons.ts) |
| 1.21 | AWP core (damage, accuracy, bolt cycle, reload) | VERIFIED | |
| 1.22 | AWP zoom levels and FOV | VERIFIED | zoom FOV pinned on rig |
| 1.23 | AWP auto-rezoom restoring shot-time zoom | VERIFIED | |
| 1.24 | Per-weapon movement speed (maxspeed) | [R] | unmeasurable on rig (fake-client think chain); values source-read only |
| 1.25 | Deploy / weapon-switch times | [R] (rig-blocked) | Sources: DefaultDeploy sets m_flNextAttack = 0.75s for ALL four guns (weapons.cpp:1492-1519); deploy also resets FOV/zoom to 90. RIG-BLOCKED: fake-client mid-round weapon switch (client_cmd or engclient_cmd, both tested) switches the held weapon but permanently breaks its fire path (>300 frames, no fire) - deploy timing unmeasurable on the rig; spawn-give fire-readiness artifact ~3s also masks it. Recorded as source-read per doctrine; real-client check would upgrade. REPLICA PORTED #39 (stays [R], source-read only, not rig-measured): one `deployGun` path for switch, spawn, round restart and pickup: 75 ticks no-fire (glock/USP/M4A1), AWP 145 ticks no-fire + 100 ticks scope lock; Deploy clears the Glock's burst mode and counters; deploy/reload reset the stored accuracy to the weapon's init/base for all modeled guns (pistols 0.88-0.92, cubic family 0.2) and zero the shot counter for the cubic family (#90); uses max() so a running longer lock (silencer) is never shortened. The deploy gate is player-level (reference m_flNextAttack): it also refuses reload start, zoom, Glock burst toggle and silencer toggle; AWP zoom therefore unlocks at 1.45 s, not at the 1.0 s scope timer. Deploy resets zoom to FOV 90 on every path. A holstered Glock keeps its burst mode over a round restart until its next deploy clears it. Independent verification pending. |
| 1.26 | Reserve ammo rules | [R] | Max carry per source (weapontype.h:252-258): 9mm 120, 45acp 100, 556nato 90, 338 magnum 30. Port matches: glock 120, USP 100, M4A1 90, AWP 30 (weapons.ts). Reload takes min(clip space, reserve) (weapons.cpp:1038-1055); rig reload runs agree (reserve 250->247 for 3 rounds). Start-of-round reserve for survivors/dead players: see 1.99/1.100. A rig check of the cap is blocked by the fake-client give artifact. |
| 1.27 | Dry-fire behavior | Reference: rig-verified reload-suppression while trigger held, [R] click lock 0.2s. Port: REPLICA PORTED (#42), not VERIFIED until a played check; held semi trigger and manual reload during the lock are unverified interpretations | Rig (M4A1, trigger held through the last round, released at f600): clip hit 0 at f561, no reload started while the trigger stayed held; reload completed f916 = 305 frames (3.05s) after f~611, i.e. it began ~11 frames after release. Source (weapons.cpp:1073-1100, 1160-1185; wpn_m4a1.cpp:145-151): attack on empty = click + next-attack lock 0.2s (0.15s underwater), auto-reload only runs when no attack branch ran that frame. REPLICA PORTED (#42): empty pull = click event ('dry'), 0.2 s lock, no reload; autoReload starts only with the trigger released and the lock expired (gun.ts). Tested at the unit and game level, not played; independent verification pending. Client has no audio, so the click is an event only. Semi guns click once per press and a held semi trigger also blocks auto-reload (interpretation). Click lock 0.2s itself not separately measurable (sound only), [R]. |
| 1.28 | Crosshair spread feedback tied to accuracy | REPLICA PORTED (#53 slice 1), [U] pixel curve | Gap = atan(sim currentSpread, sent in the snapshot as PlayerSnap.spread) x screen px per radian of vertical FOV, 4 px floor; tracks air / moving / ducked / speed-tiered / shot accuracy from the sim, per weapon. AUDIT 2026-12-03 (crosshair-expansion directive): the sim cone the crosshair reads is VERIFIED per weapon and pinned - glock/USP accModel per-stance factors (pistol class: any velocity > 0 counts as moving), M4A1 cubicAcc + cubicSpread stand/silenced/move/air cones, AWP speed-tiered stateSpread (<=10 / 10-140 / >140 u/s); the client adds no heuristic of its own (crosshair.ts, pinned in shot-feedback.test.ts). OPEN measurements (builder): (a) M4A1 spread move-cone threshold - the port counts <=140 u/s as standing (m4a1-harness pin) while the pistol class and the M4A1 kick move branch are VERIFIED any-motion; (b) the crosshair pixel curve itself vs the reference, whose crosshair is closed client code, so the curve stays [U] until measured. Hidden when scoped or dead. Not played, not VERIFIED. |
| 1.29 | Knife / melee | OOS | guns-only arena directive |
| 1.30 | All other reference weapons (not in arena) | OOS | guns-only arena directive |
| 1.31 | Grenades (flash/smoke/HE) | OOS | guns-only arena directive |
| 1.80 | Damage falloff with range (per-gun range modifier) | VERIFIED | part of cycle-2 cores |
| 1.81 | First-shot accuracy | VERIFIED | part of cycle-2 cores; the first shot after a deploy/reload fires at the weapon's stored deploy/reload accuracy (M4A1 0.2 exact, rig per-shot series; AUG reload 0), see #90 and rows 1.108+ for the per-gun models |
| 1.82 | Reload cancel / partial-reload semantics | VERIFIED (weapon-switch cancel) | Rig (M4A1, 3 shots fired, reload pressed ~f381, switch to knife f483, back f504): clip stays 27 and reserve stays 250 for 600 more frames, no resume. Control without the switch: reload completes f686 (305 frames after start, clip 27->30, reserve 250->247). Source: Holster clears m_fInReload (weapons.cpp:1680-1690). Port clears reloadDoneTick on switch (game.ts:321) - matches. Partial/shell reload: no such weapon in scope (OOS). |
| 1.83 | Scope-in / unscope delay timing | VERIFIED (toggle) / see 1.25 (deploy) | Rig (AWP zoom runs awp5-awp7): zoom changes the same frame as the press (90->40->10->90, no scope-in animation delay on the server), next toggle locked 0.3s (matches wpn_awp.cpp:92 secondary attack). Port already has the 0.3s cooldown (gun.ts). Post-deploy scope lock (1.0s) and post-fire unscope: see 1.25 / ticket #39 and the AWP refire rows. |
| 1.84 | Dropped weapon on death + pickup rules | [R] source-read. REPLICA PORTED (#44): victim drops best-weight primary/pistol (knife never) with clip+reserve, 0.75x velocity, gravity, 300 s expiry, live players pick up resting boxes only, slot conflict ignores the box, boxes cleared at round restart. Sim-tested and mutation-tested, not played; independent verification pending. Pickup bounds (28 xy, z -24/+48) copy the map-pickup bounds: unverified for boxes. Drop on DISCONNECT: not ported and source not read for it (open question: a leaving player's weapon is simply gone here). RIG 2026-12-03 (drop1/drop4/drop6/drop7, duzguns per-frame weaponbox count probe with positive control): the probe detects weaponbox entities (a plugin-created control box was logged at creation and in the per-frame count), but NO weaponbox ever spawned on a fake-client death across three armed-death scenarios: bullet-killed victim holding a taken armoury M4 (drop1, drop4) and a shooter that actively fired a given M4 then drowned fully submerged (drop7; respawn at a spawn point observed, zero box events at death or after). This rig cannot distinguish a fake-client harness artifact (death item-drop is another path, like fall damage/freeze, that does not fire for fake clients) from a real no-drop rule, so tier-A verification of death-drop position/content/pickup/expiry is NOT achievable here; the ported rules stay [R]-only pending real-client observation. A synthetic un-Spawn()'d control box surviving the round restart is inconclusive on RemoveGuns (not a real CWeaponBox lifecycle). | Source (player.cpp:1529-1640, weapons.cpp:2012-2290, multiplay_gamerules.cpp:584, 684): on death the best-weight primary/secondary-slot weapon is packed into a weaponbox (AWP > M4A1 > pistols; knife never) at the victim's origin, velocity 0.75 x victim velocity, with that weapon's ammo. Box is touched by LIVE players only, once it rests on the ground. SLOT CONFLICT: if the toucher already holds a weapon in that slot (primary or pistol) the box is ignored: no swap, weapon stays in the box. Box lives mp_item_staytime 300s and ALL boxes are killed at every round restart (RemoveGuns). Consequence here: everyone spawns with a pistol, so a dropped pistol is never pickable; a dropped M4A1/AWP is pickable by anyone without a primary. A player-initiated drop key is not part of this row. |

### Damage, armor, victim effects

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.32 | Hitgroup damage multipliers | VERIFIED | 2g set |
| 1.33 | Wall penetration (verified materials: arena wall + statue, both 0.5 concrete-type) | VERIFIED | 2f matrix + material-table addendum. Start-in-solid rig-VERIFIED (#71 comment, 2026-12-03 PM): a power-jump landing inside solid does NOT stop the bullet - the retrace ignores the containing solid (no second hit, no second dmgMod, no pen cost) and damages entities beyond; ONE surface hit per solid block however thick. M4 through the 96u solid concrete statue = 14 applied (chain 32>31>15>14, 3/3); AWP scoped through it = 56 (chain 114>57>56, 2/2). The earlier same-day thick-wall negative was an invalid run (target fell out of the world) and is retracted; the old source-derived interior multi-hit chain (50.75/56u max-thickness math) is wrong. Ported in #71: the retrace marches out of the containing solid and keeps tracing; bodies inside the containing solid are skipped and a sub-2u air gap reads as continuous solid (march granularity). The march-out costs no pen budget (literal rule; [U], not measured in the rig runs). Replica ported, independent verification pending. WALL-TYPE CENSUS SWEEP 2026-12-03 (port sim vs arena BSP, all map wall classes, M4A1/AWP/USP; orchestrator probe, throwaway script): 8u ledge walls (game_fj2dk, W+E) M4 14 / AWP 56 / USP stop; 16u sandbag walls (out_snbag2 dirt, W y-crossing + E x-crossing) M4 10-14 / AWP 42-56 by hitgroup / USP stop; 40u sandbag step M4 10 legs / AWP 42 / USP stop; 96u statue (AzStatA, reference default class) M4 14 / AWP 56 / USP stop; 16u boundary walls (AzWll, void behind) M4 14 / AWP 56 / USP stop; layered sandbag corner reads as ONE wall (contiguous-solid rule). Every port result matched the rig-verified reference values where they exist (14/56 chains exact); unmeasured lines follow the same verified model on both sides (same BSP per 1.105, same default-concrete class - the arena's Az*/game_fj2dk/out_rk5 textures are absent from the reference materials table, and OUT_SNBAG2 is its dirt class). NO mismatch found anywhere. Known open edge stays 1.34a (close target right past a dirt-wall exit). |
| 1.34 | Full material table (7 classes) | [R] + dirt VERIFIED, dirt ported in #68 | concrete-type dmgMod 0.5 VERIFIED on 2 arena surfaces (2f); dirt class VERIFIED (sandbag rig run, #68): dmgMod 0.5, power UNCHANGED (35u 5.56mm entry jump cleared a 16u wall in one hop; chain 32>31>15>14, concrete's 11-chain ruled out); metal/grate/vent/computer/tile source-read only. Start-in-solid behavior as in 1.33 (rig-VERIFIED via the 96u statue through-shots) |
| 1.34a | Close target just past a penetrated wall's exit (<19u) | UNCHECKED (rig attempt 2026-12-03, inconclusive at short range) | Replica behavior: the entry jump teleports the trace source to just past the wall; a target whose box the source lands in or past is hit at the jump point (rayBox t=0 inside the box) with finalDist 0, so no range falloff applies on the final segment. Rig: through the 96u statue, M4 applied 14 (chest) at BOTH 16u and 79u past the exit face - both falloff models truncate to the same value at those distances, so the reset question is still open. A >1000u post-exit shot (15 x 0.97^2.15 = 14 vs 13 at ~1500u would separate them) is blocked by map geometry east (obstacle at x~-2144 past the statue, floor drops to -64) and north (the z48..208 staircase crosses the line). Needs either a longer clean line behind a penetrable wall or a two-wall setup with a controlled gap. Also found: the old 2f sandbag corridor at x=-2572 has the cfg spot (-2572,460,277) INSIDE the upper sandbag step (y430..632, z224..264); bots there are embedded 23u, and in the archived 2f runs the shooter was squeezed to y=432.03 and the target pushed to x=-2464 (the dirt dmgMod 0.5 result stands - the shot crossed the bag diagonally - but those runs' geometry notes are unreliable). |
| 1.35 | Kevlar damage reduction ratio | VERIFIED | Model (issue #30, supersedes #26): health = trunc(ratio x raw); armor consumed = (raw - ratio x raw) x 0.5 as FLOAT. Ratios USP 0.50, M4A1 0.70, AWP 0.975. Raw chest dmg are exact ints (31.0/32.0/114.0; earlier .99 readings were a rig logging-format artifact - USP 15-vs-16 resolved, no anomaly). Exhaustion VERIFIED on rig: health = int(raw - 2 x pool), armor zeroed (M4 pool4 -> 23, USP pool5 -> 22, AWP pool1 -> 112) - DIVERGENCE from published sources' raw - pool, binary wins. Unarmored multiplied dmg also int-truncated (stomach 38.75 -> 38, legs 23.25 -> 23); flinch uses float dmg, legs no flinch. Armor stored float, HUD floor for display only. REPLICA PORTED #31 (armored) and #32 (unarmored limb truncation, float flinch damage exposed, legs no flinch; flinch itself not wired, ticket #18); reference-measured, independent verification pending. See docs/fidelity/armor.md |
| 1.36 | Helmet behavior | VERIFIED | Rig head+helmet recheck (notes SESSION-8, armorhead2): M4A1 head hit raw 123.99, health -86 (int of ratio x dmg), armor 37.197 x 0.5 = 18.6 consumed, consistent with the kevlar model of 1.35. Helmet-equipped hits take the armor branch, flinch suppressed (rig punch 0.000). Spawn equipment (100 armor + helmet every spawn) is the existing design behavior, see docs/fidelity/round-flow.md:155, not a measured reference fact (the reference starts with none; buy skipped by Karim's ruling). |
| 1.37 | Flinch, chest/stomach (dmg x -0.1 punch, standard decay) | VERIFIED | chest case on rig (22.99 -> -2.299; stomach float 38.75 -> -3.874); pre-armor float damage; suppressed while kevlar equipped (builder-reported). REPLICA PORTED (#18, `victimFlinch`); independent verification pending |
| 1.38 | Flinch, head (with/without helmet) | VERIFIED | Rig 2026-12-03: glock head hit, no helmet, predmg 92 at 128u (pitch -4.0): punch.x = -11.999 (= dmg x -0.5 clamped at -12), punch.y = +/-9.000 exactly, both signs observed across hits (clamp-saturated, consistent with dmg x uniform(-1,1) clamp +/-9). Head aim calibration: -5.8 deg (derived) missed 3/3, -4.0 hit 2/3 at 128u vs origin-28 target. Helmet-suppression case not rig-testable (no helmet grant on fake target) - remains source/builder-report [R] within this row. REPLICA PORTED (#18), now independently verified for the no-helmet case |
| 1.39 | Flinch, arms/legs (none) | [R] | legs: none, rig VERIFIED (#32); arms source-read [R]. REPLICA PORTED (#18); independent verification pending |
| 1.40 | Camera punch on firing (attacker) | VERIFIED | PR #12 |
| 1.41 | Damage-direction HUD indicator | REPLICA PORTED (#56 PR), independent verification pending; HUD art [U] | Server sends a damage message to the victim after each damage tick: armor-absorbed amount, health taken, visible damage-type bits, and the inflictor center as the direction origin (player.cpp:7790-7815). Fall damage sends origin (0,0,0), so no direction shown. The client draws the pain compass from that origin; arrow art and timing are [U]. Replica: the hit event carries the attacker origin (feet, not the muzzle); falls emit a separate fall event with no origin, and self damage shows no arrow. The client stacks red arcs by direction, rotated with the live view yaw, fading linearly over 1500 ms, cleared on death [U: fade time and arc art are a recorded interpretation, not verified]. Ticket #56. |
| 1.42 | Hit / kill confirmation sounds | REPLICA PORTED (#53 slice 3) with PLACEHOLDER sounds, [U] sample set | Synthesized stand-in (WebAudio tone, higher for a headshot), not the reference samples; plays on your damaging shots. Not played, not VERIFIED. |
| 1.43 | Blood / impact decals | REPLICA PORTED (#53 slice 6), look [U] (judge: accept-as-unknown, Dec 3) | Decal/puff look is client art, closed client; no oracle. Replica: the shot event reports world-impact points (only where a bullet STOPS; penetrated walls get none) and the client draws a small dark quad floated 0.15u off the surface along the reverse ray (FIFO cap 64) plus a gray dust puff fading over 250 ms. No blood. Independent verification pending. |

### Match and round flow

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.44 | Spawn positions and team assignment (18 west / 20 east) | VERIFIED | from map data |
| 1.45 | Freeze time | [R] | KARIM RULED: match the reference. Default 6s (server sources). JUDGE RULED Dec 3: accept-as-unknown pending a real-client check; stays [R]. Rig status: UNEXERCISABLE on fake clients - the gamedll never binds pev->maxspeed for them at all (duzguns forced 250 manually; duzfall measured msp=0.0 through restart+freeze with the real ResetMaxSpeed executing). Mechanism source-verified: gamerules calls ResetMaxSpeed on all players at round start (multiplay_gamerules.cpp:2860), freeze branch sets speed=1 (player.cpp:8116-8118). FIRING ALSO BLOCKED during freeze: m_bCanShoot=false in freeze, true at round start (player.cpp:5936-5939, multiplay_gamerules.cpp:3738-3752) - PORTED #19 matches (movement/fire/reload blocked, aim+switch allowed). Freeze-time duck/jump restrictions are source-ADD-only (judge pass 2 #26): do not port without rig evidence. |
| 1.46 | Round timer | [R] + VERIFIED inert expiry | KARIM RULED: match the reference. Default 5 min [R]; TIME EXPIRY DOES NOT END THE ROUND on this map VERIFIED (binary, mp_roundtime 0.06 ran past 23s; no scenario entities = no expiry branch). Spec: docs/fidelity/round-flow.md PORTED #19: HUD clock 5:00 from freeze end, floors at 0:00, expiry ends nothing (VERIFIED on the binary). Clock display copy INTERPRETATION. Mechanism (judge pass 2 #22, [R]): on an objective-less map the expiry check (multiplay_gamerules.cpp:3027-3112) falls through to m_fRoundStartTime = time + 60, extending in 60s steps until elimination - consistent with the rig's inert-expiry VERIFIED result; the 60s step cadence itself is unmeasured. The judge is bringing the no-draw-at-expiry behavior to Karim. |
| 1.47 | Round flow: elimination vs respawn | VERIFIED (restart, teleport, dwell) / [R] (rest) | reference is round-based team elimination (no bomb/hostage entities in map, so elimination is the only win path; no mid-round respawn). Replica is 3-second deathmatch respawn. KARIM RULED: match the reference - rounds, freeze, elimination, spectate-when-dead; REMOVE the 3s respawn; no buy/economy. Spec DONE: docs/fidelity/round-flow.md. RIG-MEASURED on the stock server: kill -> round restart 2.9s (reproduced 3x); restart teleports ALL players to team spawn points (survivor too); survivor kept weapon + clip (M4A1 clip 24 kept); reserve ammo zeroed (methodology caveat: artificial bp value + rig bots spawn outside the normal round flow - confirm); dead player respawns with 100hp (default loadout pending weapon logging) PORTED #19: freeze -> live -> elimination -> 3.0s dwell -> restart; 3s respawn removed; no mid-round respawn; mid-round joiners wait for next round. |
| 1.48 | Ground pickups: 20 M4A1 + 12 AWP placed items, per-round respawn | VERIFIED (rig 2026-12-03) | KARIM RULED: per-round respawn as in the reference. Rig: taking a pickup sets EF_NODRAW (pev_effects bit 128) on the armoury_entity; the entity is NOT removed (classname count stays 32) and keeps solid=1; neighboring pickups untouched. Take fires on first touch frame (f=1 after spawn onto it; M4 id42 at -2048,-432 and AWP id31 at -992,544 both). Respawn: at the round restart (f=695, 2.90s after the round-ending kill at f=405 - matches the 1.102 dwell) every taken item's EF_NODRAW clears on the SAME frame, in place (no map reload; plugin state survived). Port #19 matches: taken stays gone until next round start. Harness: fx-change probe in duzguns (DUZ fxchg). |
| 1.49 | Win conditions / scoring | VERIFIED (elimination only) / [R] (scoring) | elimination-only win path (no scenario entities; VERIFIED time-expiry inert) + team round score [R]; spec: docs/fidelity/round-flow.md PORTED #19: team wipe = other team +1 round, mutual wipe = draw, no frag/time limit, endless rounds. | | |
| 1.50 | Kill feed / scoring HUD | Scoring REPLICA PORTED (#57), independent verification pending; kill feed / HUD look [U] | [R] multiplay_gamerules.cpp:3928-4036: enemy kill frags +1; team kill frags -1 and a team-kill count +1; suicide, world or fall death frags -1; deaths +1 in every case. Frags can go negative and the scoreboard shows them. Team kills are only reachable with friendly fire, which this arena does not enable (the path is unit-tested directly). Economy out of scope. teamKills is sim-only (not sent to the client or shown). Scoreboard sorts frags desc, deaths asc (layout row 1.68 stays [U]). Kill-confirmation (#53 slice 7): your own kill's feed entry highlights for 1500 ms ([U] look/duration; the issue asks only for a brief confirmation in the existing feed); suicides, teamkills, and others' kills never highlight. |
| 1.85 | Money rewards / kill bonuses / loss streak / buy flow | DNP | KARIM RULED: no buy phase / no economy purchases. Everything else about rounds matches the reference |
| 1.86 | Team switch / auto-balance | [R] | JUDGE RULED Dec 3 (option B): port the join/switch limit (mp_limitteams default 2; mover counts as leaving; multiplay_gamerules.cpp:2165-2188). Forced autobalance (default 1: after a round with teams differing by 2+, next round moves half the difference, cap 4; :1543-1600, 1735-1766) deliberately NOT ported: private friends' room. Move-pick code unread. REPLICA PORTED (#41): join/switch limit in Room.teamRefusal, counts include bots, refusal message shown in UI; boundary-tested; independent verification pending. Autobalance is a deliberate difference, noted in code. Source-read only, no rig oracle. |
| 1.87 | Bomb / hostage modes | OOS | no bomb or hostage entities exist in the map |
| 1.88 | TK penalty / friendly fire | [R] source-read, port matches | mp_friendlyfire defaults to 0: teammates take no damage (FPlayerCanTakeDamage, multiplay_gamerules.cpp:3705-3720, game.cpp:24). Shots still stop at a teammate (no pass-through), self-damage allowed. Port: ray stops at the teammate, damage skipped (game.ts:411, knife game.ts:468). TK penalty/economy: n/a (no economy). |
| 1.98 | Weapon carry-over for round survivors | VERIFIED (held weapon + clip) / INTERPRETATION (rest of inventory) | KARIM RULED: alive at round end keep weapons (reference behavior); dead players get default loadout PORTED #19: survivors keep weapons with current clip; reload/scope/recoil timers reset. |
| 1.99 | Ammo reset vs carry-over between rounds | [R] (OPEN: source vs rig conflict, source followed) | JUDGE RULED Dec 3: keep reserve per source; row stays [R] source-read, NOT verified; rig zeroing is a hypothesis, not a finding; row stays OPEN, not accepted-clean. Evidence: duzfall2 real-restart rig - survivor kept weapon+clip, reserve zeroed; CONTROL in the other direction: dead player should receive 2 spare mags per source AND owner corroboration, rig shows bp=0 - the same fake-client zeroing in both directions supports the artifact hypothesis, but no clean-path confirmation exists (CS bot route closed). Source chain: m_bNotKilled set in Spawn (player.cpp:6087), survivors skip RemoveAllItems (10679). Clip carry-over itself VERIFIED (M4A1 clip 24 kept, not fresh 30). PORTED #19 keeps survivor reserve (carriedReserve, game.ts) |
| 1.100 | Default loadout for dead players next round | [R] + owner-corroborated | KARIM RULED + corroborated Dec 3: dead players start melee + team sidearm + 2 mags (matches source-derived loadout). PORTED #19 (PR #20, merged, live). Still ideally real-client confirmed via the Ham-think rig path |
| 1.101 | Team balance / switch between rounds | [R] | See 1.86: join/switch limit ported, forced autobalance spec-only by judge ruling. |
| 1.102 | Round-end handling (end conditions, intermission timing) | VERIFIED (dwell 3.0s) | part of the round-loop spec PORTED #19: ROUND_END_DWELL_SECONDS = 3 (binary, 4 reproductions; sources say 5). Round-end banner copy [R]. |
| 1.103 | Reserve-mag counts through round restart on the harness | GAP (rig limitation, recorded per judge Dec 3) | Reserve ammo (m_rgAmmo) reads ZERO for fake clients after a real round restart in both directions: survivors (source says keep) and dead players (source + owner say 2 fresh mags). The fake-client restart path zeroes reserve regardless, so reserve-mag counts are UNREADABLE on the current harness. Affects rows 1.99/1.100. Real-client route (stock server bots) is closed: bot_add is a no-op on the dedicated binary |

### Sounds

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.51 | Footstep sounds per surface material | REPLICA PORTED (#60 PR) gameplay part, independent verification pending; samples accept-as-unknown [U] | Source (pm_shared.cpp PM_UpdateStepSound, played at normal attenuation): no step sound at speed <= 150 u/s (timer reset to 400 ms), so walking (130 u/s) is silent. Over 150 on the ground: interval 300 ms, volume 0.5 concrete/metal/grate/tile, 0.55 dirt, 0.7 vent. Ducking: interval +100 ms, volume x0.35 once duck time < 950. Ladder: 350 ms +100, vol 0.35. Knee in water: 600 ms vol 0.65; feet in water: 300 ms vol 0.5. No steps while frozen. Per-surface samples stay placeholders. Judge upgrade requested Dec 3: done for the gameplay part. Replica: the sim emits a step event (id, volume, surface) from the movement step; the knee/feet water points are probed with pointContents at 0.2 x the active hull's height above the feet (the reference's hull-centre - 0.3 x hull; the active hull follows ducking from the key press, not the lagging ducked flag) and at the swim water level; the surface seam reads the world material when the map exposes one and passes metal/grate/tile/vent/dirt through; the arena's only rig-classed non-concrete surface is the sandbag emplacement texture out_snbag2 (dirt class, rig-verified in issue #68's penetration check), which now steps as dirt 0.55 (#53 footstep slice). Wood/computer-class textures and the arena's other custom texture names read as concrete, matching the reference's default for textures its closed texture-type table does not list. Ladders do not exist on arena, so the ladder rule is unit-tested only. The client plays one synthesized placeholder sample per surface class (NOT the reference samples, [U]), positional for other players. Review round (PR #66): timer lifecycle matches pm_shared order - PM_ReduceTimers counts the timer down every frame frozen or not, PM_UpdateStepSound gates on timer then FL_FROZEN then the speed rule, so frozen and slow ticks drain the timer and the 400 ms slow park fires only once drained; spawning (round start included) resets the timer. Knee and surface probes run only when a step can play. A fall-killed player plays no step on the death tick. The server delivers step events only to seats within 1250 u ([R] ATTN_NORM 0.8 over the 1000 u nominal clip distance): sound locality, not an anti-cheat claim. |
| 1.52 | Weapon fire sounds (incl. silenced variants) | REPLICA PORTED (#53 slice 3) with PLACEHOLDER sounds, [U] sample set | Synthesized noise bursts per weapon (M4A1, USP, Glock, AWP, one silenced), plus dry click, reload start / clip, deploy; other players' shots attenuate with distance ([U] curve). Not the reference samples. Footstep material sounds live in row 1.51 (ported, per-surface placeholders). Not played, not VERIFIED. |
| 1.53 | Reload / draw / toggle sounds | APPROVED accept-as-unknown (judge, Dec 3) | Reload/draw/toggle sample files and timing offsets are asset side. Reload and deploy durations themselves are VERIFIED/[R] (rows 1.22, 1.25). Replica: placeholder sounds cued to those times. |
| 1.54 | Jump / land / fall-pain sounds | APPROVED accept-as-unknown (judge, Dec 3) | Fall-pain damage is VERIFIED (fall-damage.md). Jump/land/pain sample choice is asset side. Replica: placeholders. |
| 1.55 | Bullet impact sounds per material | APPROVED accept-as-unknown (judge, Dec 3) | Impact sound per material is asset side. Replica: placeholders. |
| 1.56 | Water sounds (entry, swim, drown) | APPROVED accept-as-unknown (judge, Dec 3) | Splash/muffle only (judge ruling); samples are asset side. Rides with the swim lane #43. |
| 1.96 | Sound distance attenuation | accept-as-unknown, partly [R] | Sound level constants are in the published sources: normal attenuation 0.8, idle 2.0, static 1.25, none 0 (common/const.h:661-665); footsteps use normal. The distance curve itself runs in the closed engine. The judge belief (distance plus PVS/PAS culling, no geometry occlusion) is NOT confirmed by any source I could read; I did not find an engine source for it, so it stays unverified. Replica: a linear falloff with distance scaled by the attenuation value (the recalled Quake-family rule: gain = 1 - distance x attenuation / 1000), recorded as an interpretation, with no occlusion. |
| 1.97 | Sound occlusion | accept-as-unknown, partly [R] | Sound level constants are in the published sources: normal attenuation 0.8, idle 2.0, static 1.25, none 0 (common/const.h:661-665); footsteps use normal. The distance curve itself runs in the closed engine. The judge belief (distance plus PVS/PAS culling, no geometry occlusion) is NOT confirmed by any source I could read; I did not find an engine source for it, so it stays unverified. Replica: a linear falloff with distance scaled by the attenuation value (the recalled Quake-family rule: gain = 1 - distance x attenuation / 1000), recorded as an interpretation, with no occlusion. |

### View and visuals

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.57 | Base FOV and aspect-ratio handling | [R] | recorded chosen value: default_fov 90 (public engine default), aspect = horizontal-plus; reason: public default, no renderer source; status: no strong oracle - accept-as-unknown recorded |
| 1.58 | Viewmodel size / position | accept-as-unknown [U], A/B pending | Viewmodel position is set by each weapon model file (offsets baked in the model) and the closed client; the published SDK only adds the bob offset and gun angle sway to the view origin (view.cpp), not a per-weapon position. No source or rig oracle for the per-weapon offset. Current box viewmodel is an interpretation. Upgrade path: compare against reference footage at a fixed FOV for each of the four guns, record the measured screen offsets, and scale them with FOV and aspect. Not done; needs footage. |
| 1.59 | View bob (idle/walk sway) | REPLICA PORTED (#62 PR) formula, independent verification pending; cvar [U] | Published SDK view.cpp V_CalcBob: only while on the ground; bobtime += frametime; cycle = (bobtime mod bobcycle)/bobcycle; if cycle < bobup: cycle = pi*cycle/bobup, else cycle = pi + pi*(cycle-bobup)/(1-bobup); bob = horizontal speed * cl_bob; bob = bob*0.3 + bob*0.7*sin(cycle); clamp to [-7, 4]; added to view origin z (and the viewmodel origin). Airborne keeps the last value. SDK defaults: cl_bobcycle 0.8, cl_bob 0.01, cl_bobup 0.5. The constants table below says cl_bob 0.002; that value has no source in my notes and conflicts with the SDK, so cl_bob is OPEN between 0.01 (SDK) and 0.002 (unsourced) until an A/B with reference footage. Replica: the formula with cl_bob 0.01 ([R] SDK source default; retail unverified, no human A/B - formula independently reviewed), render-only. Camera height plus the SDK V_CalcRefdef viewmodel block (origin += bob x 0.4 x forward, origin z += bob; YAW -0.5 x bob, ROLL -1 x bob, PITCH -0.3 x bob, degrees) mapped onto the viewmodel pass; never the sim. Whether the retail game changed the formula is unknown (closed client). |
| 1.60 | Muzzle flash | REPLICA PORTED (#53 slice 1), [R] intensities / [U] look | Server intensities [R]: M4A1 512, USP 128, Glock 256, AWP 256; silenced none. Additive sprite at the viewmodel muzzle for 40 ms ([U] duration) on real shots only, never on dry fire. Third-person (#53 slice 4): additive sprite at the shooting avatar's muzzle (local (35,-8,44) over the feet, yaw-rotated; [U] attach point) on every other-player shot event. Not played, not VERIFIED. |
| 1.60a | Viewmodel fire / draw / reload / bolt motion | REPLICA PORTED (#53 slices 1+5), [U] shapes | [R] each weapon plays its own fire/draw/reload/bolt animation (SendWeaponAnim); the animations themselves are closed-client [U]. Replica: procedural kick on fire (done in slice 1, completes within the fire cycle) plus timed draw (deployTicks x 10 ms, 0.75 s default / AWP 1.45 s), reload dip+roll (weapon reload seconds, M4A1 3.05 VERIFIED duration) and AWP bolt roll (full 146-tick cycle) driven by the snapshot weapon/reloading state and the own-shot predictor. Amplitudes and shapes are recorded interpretations. Scope-in/out motion and shell-by-shell reload staging are [U]: not tracked by the replica (no snapshot signal carries them). Not played, not VERIFIED. |
| 1.61 | Tracers | TICKETED (#53), [U] parts recorded | Ticket #53. Frequency [U]; interim tracer kept. |
| 1.62 | Scope overlay | REPLICA PORTED, look [U]; zoom chain VERIFIED (row 1.83) | Zoom FOV chain is rig-VERIFIED (1.83: 90->40->10->90 same-frame, 0.3s toggle cooldown) and pinned (scope.test.ts). Overlay look is [U] closed client art: black surround outside a screen-height circle with a crisp edge and 2px ring, fine 2px black cross lines across the circle; crosshair and viewmodel hidden while scoped. Scope in/out sound: one synthesized placeholder click-whirr per level change [U], NOT the reference sample. Scoped movement penalty VERIFIED (AWP 210 -> 150, awp-harness pin). Not played, independent verification pending. |
| 1.63 | Zoom sensitivity ratio | [R] source-read (client SDK), REPLICA PORTED (#48: look.ts zoomSensitivityMultiplier, fov from the held weapon's scope list; unit-tested, not played; independent verification pending) | Client formula (alliedmodders/hlsdk cl_dll/hud.cpp, the public client SDK the reference client is built on): while zoomed, sensitivity = base x (zoomed FOV / default FOV 90) x zoom_sensitivity_ratio (default 1.2); at default FOV the saved sensitivity is used. AWP zoom levels: FOV 40 -> x0.5333, FOV 10 -> x0.1333. Port: look.ts zoomSensitivityMultiplier implements the formula (pinned in scope.test.ts). Client-only, no rig oracle. |
| 1.64 | View distance / fog / sky handling | CHECKED | oracle EXISTS: map data - worldspawn MaxRange 4096 (view-distance cap), no fog entity, sky texture surfaces; recorded chosen value: clip at 4096, no fog |
| 1.65 | Sun lighting (single light_environment) | DEVIATION recorded; needs a Karim call | Judge rejected the by-eye single light. Current renderer (world3d.ts) uses a flat color per material, one sun plus ambient, no textures and no lightmaps (ADR 0003/0004: original WAD textures deliberately not redistributed). The map file carries baked lightmaps and textures, so matching the reference look means extracting both from the map at build time and rendering them, which reverses that ADR decision. Product/legal call for Karim: bundle original textures and lightmaps (he accepted the license risk for the code port), or stay flat and accept this as a visible deviation. Until he answers it stays a recorded deviation. |

### HUD / UI

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.66 | Health / armor / ammo HUD | APPROVED accept-as-unknown (judge, Dec 3) | Health/armor/ammo HUD layout is client art. Values shown are sim truth. |
| 1.67 | Crosshair style and dynamics | REPLICA PORTED (#53 slice 1), [U] style | Green 4-line cross with a black outline, 10 px arms, 2 px thick: our interpretation. Pairs with 1.28. |
| 1.68 | Scoreboard | APPROVED accept-as-unknown (judge, Dec 3) | Scoreboard layout is client art. Contents: name, frags, deaths per team (scoring rules in #57). |
| 1.69 | Buy menu / team menu | DNP | parked by directive (no buy store) |
| 1.70 | Chat / radio / sprays | OOS (voice radio: KARIM RULED 12-03); chat/sprays DNP | Voice radio and voice commands are out of scope by Karim's 12-03 ruling. Text chat and sprays remain parked by the standing directive. |
| 1.89 | Death animation / death cam | [R] (behavior) / [U] (camera feel) | On death the player is put into observer mode (StartDeathCam -> StartObserver, player.cpp:4136+): weapon holstered, view starts at the death origin, then chase/free spectate. Ties to row 1.15. |
| 1.90 | Screen flash / shake on damage | [R] (trigger) / [U] (look) | The same damage message makes the client flash the screen (strength scales with damage, pain-compass color); player.cpp:7790. The victim punch (flinch) is VERIFIED separately (1.37). Flash color and fade curve are in the closed client [U]; the existing red flash (120 ms, 0.35) is an interpretation. |
| 1.91 | Shell ejection | REPLICA PORTED (#53 slice 2), [R] timing / [U] casing | [R] schedule: AWP ejects 0.55 s after the shot (end of the bolt cycle), other guns at the shot, knife none. Casing look, velocities, gravity 800, bounce 0.4, 1.5 s life with a 400 ms fade are [U]. Third-person (#53 slice 4): other players' brass ejects from the same event on the same [R] schedule, tossed right of the shooter's facing, floor at their feet. Not played, not VERIFIED. |
| 1.92 | Radar | UNCHECKED | browser-UI product call pending |

### Netcode-visible behavior

| # | System | Status | Notes |
| --- | --- | --- | --- |
| 1.71 | Tick rate | VERIFIED (rig) / [R] (stock default) | Every rig movement capture steps exactly 10 ms per server frame (gravity -8.00 u/s per frame = 800 u/s^2 x 0.01; cooldowns and decay curves all fit dt 0.01), and the reference server's own cvar list gives sys_ticrate default 100 (slashplay.gg CS 1.6 command list). Port: TICK_RATE = 100 (constants.ts). Match. Rig-frame timings elsewhere in this file (e.g. the 1.12 drowning window) count these exact 10 ms frames. |
| 1.72 | Client prediction / interpolation | [R], accept-as-unknown candidate | Public defaults: ex_interp 0.1 s, cl_updaterate 20 (older docs) vs 40 (current Steam build per ValveSoftware/halflife#395, which also says current default interp should be 2/updaterate = 0.05): the current client defaults cannot be confirmed without the reference client. Port: INTERP_MS = 100 (main.ts:27), matching the older default. Client prediction details not ported (judge: UDP transport / packet format not ported). Needs a judge pick: keep 0.1 s, or 0.05 s. |
| 1.73 | Lag compensation / hit registration window | [R], REPLICA PORTED (#49: 60-tick window = 0.5 s + 100 ms interp, with the per-player rewind cap = server-measured RTT + interp + 3 ticks slack (server ping/pong, 16 ticks until the first pong) because viewTick is client-claimed; the order of the interp add vs the cap is engine code, unread; unit-tested, not played; independent verification pending) | Reference: sv_unlag 1, sv_maxunlag 0.5 s, sv_unlagsamples 1, sv_unlagpush 0 (CS 1.6 command list). Before #49: server rewound hitboxes to the shooter's viewTick but only keeps HISTORY = 16 ticks (160 ms; the code comment says 266 ms, stale) in game.ts:92, so a shooter with ping + interp above 160 ms is silently treated as 160 ms. Needs at least 0.5 s of history. Where interp is added relative to the 0.5 s cap lives in the engine, not in the published game sources: unread. Known limit (inherent to echo-based RTT measurement): a client can delay its pong by up to ~470 ms and so reach the 60-tick ceiling on demand. This costs it no real latency (the delay is only in the reply), so the cap bounds the rewind at the 0.5 s + interp window but does not stop a client from asking for the maximum. Inflating the measured RTT does not slow its own play. |
| 1.93 | cl_interp / command rate | [R], accept-as-unknown candidate | Client defaults cl_cmdrate 30, cl_updaterate 20 or 40, ex_interp 0.1 (see 1.72). Port sends one command per tick over a reliable socket and snapshots every tick: no player-visible difference except bandwidth. Folds into the 1.72 pick. |
| 1.94 | Hitbox dims + standing/ducked hulls | [R] | source-read; not binary-verified |
| 1.104 | Entity visibility culling (PVS/PAS) | accept-as-unknown (judge, Dec 3) - deliberate deviation | Replica broadcasts every player's pos+vel to every client every tick regardless of distance/visibility; the reference networks only PVS entities (and PAS-ranged sounds). JUDGE RULED Dec 3 (option B): record plainly as an anti-cheat difference (reference PVS also limits what a wallhack sees), low stakes for a private friends room; revisit if the playtester reports pop-in oddness or if rooms open to strangers; option C (coarse LOS cull) skipped. PAS sound culling follows the sound-occlusion ruling (1.97). Judge's PVS/PAS facts are recollection [R], unverified |
| 1.95 | Packet-loss / rate behavior | OOS (transport) | Browser WebSocket is reliable and ordered; there is no packet loss behavior to match. judge-confirmable. |

Replica additions not present in the reference arena flow (bots, room codes,
browser client) are out of fidelity scope by construction.

### Enumeration additions 2026-12-03 PM (second pass)

Karim directive: dissect every aspect of the reference relevant to the no-buy
arena match. The judge's candidate list was diffed against rows 1.1-1.107;
only candidates NOT already covered became rows below (the mapping of covered
candidates to existing rows is in the orchestrator report). Numbering note:
1.108-1.116 are reserved for the implementer's PR #92 rows; this pass starts
at 1.117.

| # | Group | System | Status | Notes |
| --- | --- | --- | --- | --- |
| 1.147 | Weapons | Per-weapon recoil punch tables (attacker view punch per shot) | UNCHECKED (partially rig-observed) | Each weapon's Fire path sets pev->punchangle with per-weapon random ranges (wpn_m4a1.cpp, wpn_usp.cpp, wpn_glock18.cpp, wpn_awp.cpp); decay runs per frame in the player post-think. The rig logs per-frame punch columns, and the 1.107 campaign already showed burst bullets carry accumulated punch into the bullet path. Per-shot punch values and decay per weapon (incl. silenced M4A1 and glock burst mode) are not yet enumerated or diffed against the replica. Rig-measurable (tier A). KickBack mechanics (judge pass 1 #7, [R]): punch per shot = shots x upmod + upbase with per-weapon clamps, direction flip probability 1/(dc+1). |
| 1.118 | Weapons | Per-weapon penetration power table | UNCHECKED (partial rig evidence) | Penetration power is per ammo type (weapontype.h). Rig evidence so far: M4A1 and AWP pass 96u concrete (1.33); glock and USP never pass any tested wall (List 2 out_snbag2 negatives). Ties to 1.33/1.34/1.34a. Source table (judge pass 1 #12, [R]): power/max-distance per ammo - 9mm 21/800, 45ACP 15/500, 50AE 30/1000, 762 39/5000, 556 35/4000, 338 45/8000, 57mm 30/2000, 357SIG 25/800; material mods: metal power x0.15 dmg x0.2, concrete power x0.25 (dmg default 0.5; both concrete values rig-verified in 1.33/1.34), grate x0.5/x0.4, vent x0.5/x0.45, tile x0.65/x0.3, computer x0.4/x0.45, wood dmg x0.6, default dmg x0.5. Reconcile in the deep walk: glock 9mm power 21 vs the rig-verified 16u dirt-wall stop (List 2). |
| 1.119 | Weapons | Player-body penetration (bullet through one player into a second) | part VERIFIED, rest UNCHECKED | Verified sub-case (1.106): underwater double-hit, legs 23.25 then chest 22.00, per-segment int-truncated chain with the x0.75 damage pass. Open: multi-enemy chains, hitgroup-order dependence, through-teammate with friendly fire on (FF off stops at the teammate, 1.88). |
| 1.120 | Weapons | Player-initiated weapon drop (drop command) | UNCHECKED | Source: the player drop path packs the held weapon into a weaponbox like the death drop (1.84, weapons.cpp). Replica: whether a drop key exists is unknown. Sub-cases: drop during reload, drop of the only weapon. |
| 1.121 | Weapons | Armoury pickup with an occupied slot (swap semantics) | UNCHECKED | Rig observation (1.107 campaign): touching the M4A1 armoury item while holding the sidearm auto-gave AND switched to the M4A1 at spawn. Untested: touching an armoury primary while already holding a primary (swap with the old weapon dropped, or ignored, per the source touch path). Rig-measurable. |
| 1.122 | Weapons | Accuracy lifecycle matrix per arena weapon (deploy / reload / idle / mode toggle) | part VERIFIED, rest UNCHECKED | Rig 2026-12-03: M4A1 idle 1.5s keeps stale accuracy (the first post-idle shot fires at the sprayed value 1.0, then the ladder restarts: the shots-fired counter decays, m_flAccuracy does not); USP reload and USP deploy both reset accuracy to 0.92 (first-shot cone 0.0083 exact). M4A1 reload reset CONFIRMED via the empty-clip auto-reload path (2026-12-03 PM: first post-reload shot cone 0.0043 = 0.02x0.2, the deploy accuracy; the manual reload button never engages on fake clients - rig limitation). AUG reload resets to 0.0 (row 1.110). Open: glock deploy/reload/idle, AWP deploy/reload/idle, glock burst-toggle effect on accuracy. |
| 1.123 | World | Spawn view yaw/pitch per spawn entity | UNCHECKED | Spawn entities carry angles; replica spawn facing not yet diffed against the map-data angles. Player-experienceable at every round start. Map-data oracle. |
| 1.124 | World | Map ambient sounds + worldspawn key census | CHECKED (map data, 2026-12-03) | Entity-lump census: zero ambient_generic, env_sound, trigger_*, or env_* entities in the arena map; there is no map ambient audio to port. Worldspawn keys in full: wad list, mapversion 220, a map title string (message; no gameplay effect), MaxRange 4096 (row 1.64), classname. No skyname key (engine default sky), no sounds or waveheight overrides. |
| 1.125 | Sounds | Bullet flyby / near-miss crack | [U] UNCHECKED | Near-miss snap sounds are closed-client behavior; no published source. Accept-as-unknown candidate; the practical oracle is A/B client capture. |
| 1.126 | Visuals | Third-person player animation poses + held-weapon world model | [U] UNCHECKED | Run/duck/aim/death poses and the visible held weapon on other players are model/client art; replica avatars are interpretations. Related sound events for other players are covered in 1.51/1.52/1.60/1.91. |
| 1.127 | Visuals | Corpse and death-animation visuals | [U] UNCHECKED | Death cam behavior is 1.89; the visible corpse and death pose itself are model art with no source oracle beyond A/B. |
| 1.128 | Visuals | Muzzle-flash dynamic world light | [U] UNCHECKED | The reference client briefly lights nearby geometry on each shot (dynamic light); the sprite row 1.60 does not cover the world light. Closed client; A/B oracle only. |
| 1.129 | HUD | Flashlight | UNCHECKED | The reference has a flashlight command gated by mp_flashlight (game.cpp); the arena is sun-lit and the effect is a view-attached light cone. Decide DNP vs port; record the cvar default either way. |
| 1.130 | Damage | VERIFIED (rig 12-03, mechanism) | [R] source-read (judge pass 1 #15), rig-verify queued | EXISTS in the reference (supersedes this row's initial believed-absent guess): small hits apply velocity modifier 0.5; a large flinch (target speed < 300) applies knockback 170 with modifier 0.65; the modifier recovers +0.01 per frame back to 1. Rig-verify plan: shoot a running fake client and watch the per-frame speed drop and recovery. 12-03 RIG VERIFIED (mechanism): patched rig (V config line: target RunPlayerMove forward-move + maxspeed 250 + per-frame velocity log; per-frame target-tracking aim). AK hit on a target running 250 u/s: velocity chopped 250 -> 110.7 in one frame (~x0.44), then an asymptotic settle to a ~38.8 u/s floor (~15.5% of max) within ~10f while input held; a second hit 10f later drove velocity NEGATIVE (-22.1, knockback along bullet direction); recovery begins immediately (~+1.5-9.5 u/s/f, accelerating curve), exceeds the floor 13f after the last hit, full 250 u/s restored ~62f after the last hit. Mechanism + magnitudes consistent with judge #15 (velmod 0.5/0.65, knockback 170, +0.01/f recovery); exact constants remain source-read, not frame-extracted. |
| 1.131 | Movement | Duck/unduck under a ceiling (blocked unduck) | UNCHECKED | pm_shared unduck path: when the stand trace hits a ceiling the player stays ducked. Arena relevance: the east-ledge header beam at torso height (1.105) and the ledge roof make this playable. Rig-measurable. |
| 1.132 | Movement | PM_ClipVelocity wall-slide behavior | UNCHECKED | Clip-velocity projection on contact (pm_shared): strafing into a wall slides along it preserving tangential speed. The arena is flat with vertical walls, so surf ramps do not exist, but wall-strafe slide speed is player-feelable. Rig-measurable (angle-into-wall runs). |
| 1.133 | Movement | Stuck push-out / overlap resolution | UNCHECKED | What the reference does when a player ends a frame inside world geometry or another player (spawn overlap, water-exit into geometry): pmove stuck handling vs game-side push. The spawn case pairs with 1.135. |
| 1.134 | Movement | Player-vs-player collision: standing on heads | UNCHECKED | Player-standing is ground in the movement source; whether jump boosts off a head work, and how landing on a player interacts with fall damage (1.8), are unmeasured. Rig-measurable with two fake clients. |
| 1.135 | Round flow | Spawn-point selection and occupancy (telefrag absence) | UNCHECKED | Source: gamerules spawn-spot selection (g_pLastSpawn cycling, validity checks) in multiplay_gamerules.cpp; the reference has no telefrag. Occupied-point behavior and selection order are player-experienceable at every round start. Source detail (judge pass 2 #27): CT spawn class info_player_start, T info_player_deathmatch (both present in the arena census, List 2), cycled via SelectSpawnSpot, skipping spots with a player within ~64u (unverified); team size is limited by spawn count (18 west / 20 east in the arena) - replica behavior when a team exceeds the spawn count is undefined: decide cap vs shared spots. |
| 1.136 | Round flow | Map-end conditions and intermission | UNCHECKED | mp_timelimit / mp_maxrounds / mp_winlimit defaults (game.cpp) and the changelevel/intermission path. 1.49 covers endless rounds; this row closes the map-end branch explicitly (expected inert at defaults). |
| 1.137 | Round flow | Spectate restriction cvars (mp_forcecamera, mp_fadetoblack) | UNCHECKED | Defaults in game.cpp; when set they restrict dead players to team chase view or black the screen. Ties to 1.15/1.89; record the reference defaults and port the dead-spectate behavior accordingly. |
| 1.138 | HUD | Teammate name display under crosshair | [U] UNCHECKED | The client HUD shows a teammate's name when aimed at; enemy names are not shown in default modes. Client art; A/B or accept-as-unknown. |
| 1.139 | Netcode | Client prediction error smoothing | INTERPRETATION, UNCHECKED | The reference client smooths position corrections over several frames; the replica client prediction architecture differs. Parity target is an interpretation call first, measurement second. Pairs with 1.72. |
| 1.140 | Round flow | TK punish / auto-kick cvars (mp_tkpunish, mp_autokick) | UNCHECKED (inert while friendly fire off) | Defaults in game.cpp; the kick paths are dormant under mp_friendlyfire 0 (1.88) but should be documented for completeness and for any future FF-on ruling. |
| 1.142 | Weapons | Shots-fired decay (autos) | VERIFIED (rig 12-03) | Stored shots-fired decays -1 per 0.0225s once 0.4s has passed without firing, cap 15. This is the counter side of the idle-stale behavior rig-verified in 1.122: after a 1.5s idle the counter has fully decayed but m_flAccuracy has not, so the first post-idle shot fires at the stale value and the ladder then restarts from the decayed counter. Consistent with the M4A1/AK/Galil/AUG idle runs (150f idle -> stale-value shot, then a fresh ladder). 12-03 RIG VERIFIED: AK 6-shot spray (post-shot acc 1.25, counter 6), 0.51 s idle, next shot post-shot acc = 0.35 => counter fully decayed within 0.51 s of the last shot (0.4 s hold + <=0.11 s decay, consistent with the 0.0225 s/count source rate); no-decay would have read 1.25. |
| 1.143 | Weapons | Attack-delay creep (GetNextAttackDelay) | [R] source-read (judge pass 1 #10) | Next-attack-delay handling can creep across frames; mechanism source-read only. Rig-observable as shot-spacing drift in long auto bursts; none observed beyond the 9-10 frame cycle jitter so far (A300 runs). |
| 1.144 | Weapons | Spread distribution shape + trace range | [R] source-read (judge pass 1 #11), rig-consistent | FireBullets3 builds the spread vector as the sum of two uniform(-0.5,0.5) draws per axis (triangular distribution); trace range 8192u (USP 4096u). Rig: the frozen fake-client RNG fixes one constant vector d = (-0.481,-0.557), |d| = 0.737 for every shot (1.107 method), consistent with fixed draws feeding the triangular construction; the distribution shape itself is not rig-measurable with frozen RNG (one sample). |
| 1.145 | Bots | Bot perception/combat behavior set | [R] source-read (judge, via the bots implementer), DOC-only: no oracle for difficulty | Numbers (source-read, unverified): hearing ranges/priorities; noise error 400xdist/2000; investigate chance; reaction time 0.3s; first-sighting aim penalty skill/(1+turn); aim focus/offset model; fire cadence by weapon class; AWP zoom by range; hunt = pick the unseen-longest area, give up after 30s; hide time 15+5xaggression. Bot difficulty feel has no tier-A oracle; this row tracks source-read parity of the rules only. |
| 1.146 | Bots | Bot idle / attack / path-cost behavior (deathmatch scenario) | [R] source-read (judge bot pass 2), DOC-only: no oracle for difficulty | The arena map has no objectives, so bots run the deathmatch idle behavior (cs_bot_idle.cpp ~860-880): safe time 15+5xaggr s with knife/run; follow if following; an AWP carrier has a 10% chance to camp (hide within 2000u, hold rand(10,30)s); else Hunt. Attack: dodge chance 80xskill (x2 with knife, 100 if skill>0.5 and outnumbered), states steady/slide L/R/jump, new dodge every rand(0.3,1)s; crouch 50% beyond 750u else 20x(1-aggr)%; retreat if pinned 7-10s or outnumbered+coward; scope wait 0.2+reaction; sniper min range 310; retaliate if hit in the last 3s; ambush 33% for rand(3,15)s. Path cost: SAFEST adds distx(1-0.95xaggr)x100xareaDanger, crouch x5, drop-down fall-damage cost 100xdmg^2, teammate crowding 50000xn/avgSize; the danger learning layer decays. Replica quota is its own fill-to-6v6 rule. All objective/buy/radio/hostage/shield bot rows are deliberately-not-ported. |
| 1.147 | Weapons | SG552 accuracy ladder | VERIFIED (rig 12-03) | Deploy 0.2; post-shot acc = 0.3 + floor(n^3/220), cap 1.0 (identical ladder to M4A1): plateau 0.30 for shots 1-6, cap 1.0 from shot 7; idle decay resets counter (0.30 after 150f and 30f idles). Cone model and zoom-state cones not yet measured. |

---

## List 2 - arena map data inventory (entity classes and brush contents)

Parsed from the arena map file. This is the complete entity census: every
entity class present, with counts.

| Entity class | Count | Status | Notes |
| --- | --- | --- | --- |
| worldspawn | 1 | CHECKED | map metadata only |
| light_environment | 1 | UNCHECKED | sun lighting; visual parity row 1.65 |
| infodecal | 16 | DNP | baked light decals; no gameplay effect |
| info_player_start | 18 | VERIFIED | west / Blue spawns |
| info_player_deathmatch | 20 | VERIFIED | east / Red spawns |
| armoury_entity item 6 (M4A1) | 20 | GAP | ground pickups; replica pickup + per-round respawn behavior unaudited (queue #8) |
| armoury_entity item 10 (AWP) | 12 | GAP | same |

No trigger, hurt, ladder, or clip entities exist in the map data.

Brush content and texture census (all 20 textures):

| Texture(s) | Count | Behavior | Status |
| --- | --- | --- | --- |
| `!watergreen` | 30 faces | water volume: trench, max depth 256u | GAP (swim lane, judge ruling) |
| `sky` | - | sky surfaces | CHECKED (visual only) |
| `cstrike_fj2dk` (-0/-1) | 2 variants | concrete-type wall: pen factor 0.5, concrete steps/impacts | pen VERIFIED; sounds UNCHECKED |
| `AzStatA` | 1 | statue = SOLID 96x96x96 concrete block (bullets clip at render faces all sides; interior solid; players collide). Pen factor 0.5 (concrete-type) | pen + clip shape VERIFIED (2026-12-03 rig scan + 96u through-shots + player-collision probe); sounds UNCHECKED |
| `AzGrass`, `AzGrnd` | 2 | grass/dirt ground: footstep material | UNCHECKED |
| `AzDirt` (-0/-1/-2/-3) | 4 | dirt ground: footstep material | UNCHECKED |
| `AzWll` (-0/-1) | 2 | wall material: pen + footstep/impact | pen accept-as-unknown [R] (judge, Dec 3): rests on the materials.txt default (concrete) plus two verified concrete textures; no playable shot line exists through AzWll (16u boundary walls, void behind); re-open if a boundary wall ever becomes shootable; sounds UNCHECKED |
| `out_rk5` (-0/-1/-2/-3) | 4 | rock: footstep/impact material | UNCHECKED |
| `out_snbag2` | 1 | sandbags: dirt-class pen (dmgMod 0.5, no power decay) + sounds | pen VERIFIED (#68, rig chain 32>31>15>14 through a 16u bag) and ported (#68; wallpen-harness pins the classification, the full-power entry jump, and the one-hop pass through a box-world slab; the exclusion of concrete's 11-chain rests on the rig, independent verification pending; USP+glock pen-1 negatives VERIFIED: 3 shots each, 0 damage events); sounds UNCHECKED |
| `AzTrim` | 1 | trim material | UNCHECKED |

The `-N` prefixes are random-tile variant selectors, not separate materials.

Geometry: full collision survey VERIFIED (boxes derived from map data);
trench water volume surveyed (surface z=-64 over x -1920..-1664, floor z=-320,
max depth 256u = 3.5x standing height; ground corridor interrupted; plateau
ring bridges above; grass banks at both ends are the swim-out routes).

---

## List 3 - player-feelable console-variable defaults

Engine defaults from the movement-physics source. The actual reference-server
config may override these; each is UNVERIFIED until confirmed on the rig.

| Cvar | Engine default | Status | Feel |
| --- | --- | --- | --- |
| sv_gravity | 800 | [R] VERIFIED via fall arcs | jump/fall feel |
| sv_friction | 4 | [R] VERIFIED via ground set | stopping |
| sv_accelerate | 5 | [R] | ground acceleration |
| sv_airaccelerate | 10 | [R] VERIFIED via air capture | air control |
| sv_wateraccelerate | 10 | [R] UNVERIFIED | swim (gap) |
| sv_waterfriction | 1 | [R] UNVERIFIED | swim (gap) |
| sv_stopspeed | 100 | [R] | ground stop threshold |
| sv_stepsize | 18 | [R] VERIFIED via stairs | step-up |
| sv_maxvelocity | 2000 | [R] | velocity clamp |
| edgefriction | 2 | [R] | edge slide |
| sv_footsteps | 1 | [R] | footstep sounds on |
| default_fov | 90 | UNCHECKED | base FOV (row 1.57) |
| zoom_sensitivity_ratio | 1.2 | [R] | public client SDK default (hud.cpp); see row 1.63 |
| m_yaw / m_pitch | 0.022 | [R] | mouse-to-angle |
| cl_bobcycle / cl_bob / cl_bobup | 0.8 / 0.01 (SDK, recorded interim; 0.002 unsourced) / 0.5 | REPLICA PORTED (#62 PR), cvar [U] | view bob (row 1.59) |
| mp_freezetime | (server config) | UNCHECKED | rig-measurable (queue #3) |
| mp_roundtime | (server config) | UNCHECKED | rig-measurable |
| mp_friendlyfire | 0 | [R] | default 0 in game.cpp:24 (CVAR_REGISTER game.cpp:281); the game rules also reset it to 0 (multiplay_gamerules.cpp:359). Port: off by default. Team-kill scoring still ported in #57 for if it is switched on. |
| mp_footsteps | 1 (on) | [R] partial | source only fetches the engine cvar pointer (game.cpp:270); the default value lives in the engine, not the sources. Recorded as on (footsteps audible) since the reference plays them by default. Accept-as-unknown on exact default; no gameplay effect beyond sound. |
| sensitivity | user setting | n/a | per-player, no parity target |

---

## Coverage summary (this pass)

Rows in audit scope across all three lists (excluding DNP / OOS / n-a): 169
(second enumeration pass 2026-12-03 PM added 1.117-1.140; implementer #92 added 1.108-1.116; judge pass 1/2 rows added 1.142-1.146; SG552 ladder 1.147)
- VERIFIED (tier-A differential rig measurement): 31 (18.3%)
- [R] source-read, tier B, not verified: 23
- GAP (checked, deviation found, ticketed or ruled): 17
- UNCHECKED: 93

Characterized (VERIFIED + [R] + GAP + CHECKED): 76/169 = 45.0%.
Every UNCHECKED row is a gap by default and flows into the queue below in
priority order. Rows marked with two tags (e.g. a cvar whose engine default is
[R] but whose reference-server value is UNVERIFIED) count once, at the
stronger status. Round-dependent rows are ruled by Karim (match the reference,
no buy/economy); the round-loop spec gates them.

## Unchecked-row prioritization (judge Q3)

Order: player-feel impact x frequency. Movement and gunplay first, then
damage/armor/hitgroups, then round flow (blocked on Karim), then audio/HUD.

Tier-A-able via the stock-server harness (fake-client rig, per-frame CSV; no
disassembly needed) - about 26 of the unchecked rows:

- Movement (10): edge friction, fall damage, duck-jump, crouch transition +
  hull, slope sliding, landing effects, walk-silent, bhop speed cap, swim
  trio when the lane is scheduled.
- Weapons (8 + spread/recoil, judge standing condition 1): burst mode,
  deploy/switch times, reserve ammo, dry fire, scope delay, reload-cancel,
  dropped weapons, pickup behavior (spec-level while round flow is pending).
  SPREAD and RECOIL are explicitly tier-A-covered: recoil via the logged
  per-frame punch vectors (already VERIFIED for all four guns), spread via
  wall-scatter captures and the per-shot trace log (the rig's trace forward
  records every shot's path, so per-shot bullet direction IS logged).
- Damage/armor (5): armor reduction, helmet, whether the reference server
  grants armor at all, flinch head (after pitch-sign fix), armor-vs-drown.
- Round flow (now un-parked per Karim, spec-first): freeze time, round timer,
  elimination/respawn timing, carry-over, pickups. The round loop gates these
  rows, so docs/fidelity/round-flow.md is the next spec.

Not tier-A-able on the server rig (~38 rows): client-side feedback and visuals
(crosshair feedback, damage indicator, blood/decals, shell ejection, death
cam, flash/shake, HUD rows, radar, muzzle flash, tracers, view bob, lighting),
audio rows (footsteps, weapons, impacts, attenuation, occlusion - weak oracle:
A/B demo capture), netcode semantics (decision applied; implementation rows,
not measurements). These close by [R] public defaults + recorded
accept-as-unknown + A/B capture, never silently.

## Gap queue (priority order)

| # | Gap | Source rows | How it closes |
| --- | --- | --- | --- |
| 1 | ~~Flinch head case~~ | 1.38 | CLOSED 2026-12-03: no-helmet case rig-verified (pitch -4.0 hits head at 128u; -5.8 derived value was wrong). Helmet case stays [R] from source (not rig-testable) |
| 2 | Swim + water-jump-out + drowning lane | 1.9-1.12, 1.56, list 2 water | judge ruling: minimal model, scheduled behind gunplay/movement parity; spec exists, numbers need binary verification when the lane runs |
| 4 | Ground pickups + per-round respawn | 1.48, list 2 armoury | rig capture of pickup/respawn timing + port |
| 5 | Armor/helmet: does the reference server grant any; reduction ratios | 1.35-1.36 | rig capture |
| 6 | Freeze time / round timer / respawn timing | 1.45-1.47 | rig capture (differential timing) |
| 7 | Reserve ammo rules | 1.26 | rig capture |
| 8 | Fall damage | 1.8 | rig capture (drop tests) |
| 9 | Sidearm burst mode | 1.17 | rig capture + port |
| 10 | Deploy / switch times | 1.25 | rig capture |
| 11 | Crosshair spread feedback | 1.28, 1.67 | capture + client port |
| 12 | Zoom sensitivity ratio | 1.63 | cvar check + input port |
| 13 | Sound pass (footsteps per material, weapons, impacts, jump/land) | 1.51-1.55 | A/B capture + port |
| 14 | Visibility/scale sourcing: FOV/aspect, viewmodel, bob, view distance | 1.57-1.65, list 3 | source pass (engine-side; server sources do not cover renderer) |
| 15 | Damage-direction indicator, hit/kill sounds, blood/decals | 1.41-1.43 | A/B capture + port |
| 16 | Netcode behavior: tick, interp, lag comp | 1.71-1.73 | decision needed on parity target (INTERPRETATION) |
| 17 | Edge friction, bunnyhop emergence, spectator | 1.7, 1.14, 1.15 | rig capture |

Interim (judge ruling, water): the trench is a loud known deviation; players
falling in are not damaged and not trapped (non-solid fallback). The swim lane
removes the deviation when scheduled.

Input edges (issues #13, #37): the client latches mousedown between sim ticks (e2633b3), and each cmd carries
`firePresses`, the number of press edges since the previous cmd. The sim treats `fire && (!prevFire || firePresses > 0)`
as the trigger edge, so a release + re-press between two ticks is not lost. The room sums presses across a stall
catch-up and never repeats them on a hold tick. Older clients omit the field (0). Scope and reload presses on
consecutive ticks have the same shape and are not changed here. Not a rig-measured behavior (client plumbing);
replica-ported, independent verification pending. Sim/unit-tested, not played on a live client.
