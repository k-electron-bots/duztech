# 004 Bot navigation and roaming

Bots obey the same movement rules as players and know nothing a player could not see or hear. This spec covers the first two slices of the bot rework.

## Slice 1: nav graph (PR 86)
- `packages/sim/src/maps/arena-nav.json` is generated offline by `NAV_GEN=1 npx vitest run test/nav-gen.test.ts` (about 50 s). It floods a 32u lattice from the spawns using the real movement code, with walk, jump and crouch-jump edges.
- Nodes that touch a lip are risky: the cost is 25x and bots walk them slowly.
- The only link between the two halves is the jump from the stair top to the plateau. It is generated to land from start offsets of 3u at run speeds 210, 230 and 250, and the follower launches only from within 4u, standing still.
- Tests: every spawn reaches every other, pickups reachable both ways, strongly connected, and a real-movement walk of 24 spawn pairs at run speeds 210 and 250 that must all arrive.

## Slice 2: roaming
- `botroam.ts`: roam waypoints are one safe (non-risky) node per 192u cell and floor level. A bot with no enemy in sight picks a waypoint by weighted draw: places it has not visited lately are preferred, and so are nearer ones (the weight falls with route cost; waypoints under 250 cost are skipped). It follows the nav path to it, then picks another.
- A bot no longer tracks an enemy it cannot see. The old fixed fallback goal is gone. Unarmed bots still route to a free primary pickup over the nav graph.
- Measured (not a reference-game fidelity claim): a lone bot tours 36.6, 43.6 and 47.1% of the waypoints in 5 simulated minutes (floor 33%); no spawn pair has line of sight, first sight comes around tick 81 (about 300u out) and the first kill in 6v6 lands at 4.4 to 7.0 s. Tests pin floors below the measured minimum.

- Known limit: in 6v6 runs bots enter the water pool in every seed, always while fighting (combat strafe or backpedal off the bank, longest stay 13.7 s). Roam-only bots stay dry. A water and ledge guard for combat movement is queued in slice 4a.

## Not yet
Hunting by last-seen position and sound (slice 3). Combat movement, cover, difficulty levels (slice 4).
