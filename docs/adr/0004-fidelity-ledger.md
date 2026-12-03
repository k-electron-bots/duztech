# ADR 0004: Fidelity ledger

Karim's requirement (Dec 2 2026): "Every map and game play detail must be identical." reference game and the decompiled arena are the spec of record. Any gap is listed here. Nothing is approximated silently.

Status key: VERIFIED (sourced), UNVERIFIED (recalled from reference implementation, not checked against a source this session), DEVIATION (known difference).

## Map
- VERIFIED: geometry (162 solid cells, 136 boxes + 26 slanted stair treads), spawns (18 + 20), 32 armoury pickups (20 M4A1, 12 AWP), bounds, pit floor z=-64, plateau z=224. Source: GameBanana file 463217 BSP decompile, cross-checked three ways.
- DEVIATION: stair treads are boxed approximations (165 boxes, volume within 0.04%). Slanted collision is stepped.
- DEVIATION: flat material colors instead of the the source texture set WAD textures. The WAD textures are not redistributed.
- DEVIATION (phase 1): water trench is non-solid and has no swim physics.
- DEVIATION: team split of spawns (18 T / 20 CT) is our assignment. The BSP has no team tags.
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
