# 004 Bot navigation and roaming

Bots obey the same movement rules as players and know nothing a player could not see or hear. This spec covers the first two slices of the bot rework.

## Slice 1: nav graph (PR 86)
- `packages/sim/src/maps/arena-nav.json` is generated offline by `NAV_GEN=1 npx vitest run test/nav-gen.test.ts` (about 50 s). It floods a 32u lattice from the spawns using the real movement code, with walk, jump and crouch-jump edges.
- Nodes that touch a lip are risky: the cost is 25x and bots walk them slowly.
- The only link between the two halves is the jump from the stair top to the plateau. It is generated to land from start offsets of 3u at run speeds 210, 230 and 250, and the follower launches only from within 4u, standing still.
- Tests: every spawn reaches every other, pickups reachable both ways, strongly connected, and a real-movement walk of 24 spawn pairs at run speeds 210 and 250 that must all arrive.

## Slice 2: roaming
- `botroam.ts`: roam waypoints are one safe (non-risky) node per 192u cell and floor level. A bot with no enemy in sight picks a waypoint by weighted draw: places it has not visited lately, at a medium walking distance, are preferred. It follows the nav path to it, then picks another.
- A bot no longer tracks an enemy it cannot see. The old fixed fallback goal is gone. Unarmed bots still route to a free primary pickup over the nav graph.
- Measured (not a reference-game fidelity claim): a lone bot tours 39 to 54% of the waypoints in 5 simulated minutes; 3v3 bots get their first kill within 5.5 to 9.7 s on 6 seeds. Tests pin floors below the measured minimum.

## Not yet
Hunting by last-seen position and sound (slice 3). Combat movement, cover, difficulty levels (slice 4).
