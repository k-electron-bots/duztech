# 004 Bot navigation and roaming

Bots obey the same movement rules as players and know nothing a player could not see or hear. This spec covers the first three slices of the bot rework.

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

## Slice 3: hearing and hunting
- `botsense.ts`: a bot hears enemy footsteps and shots through walls, within range, and places the sound with an error that grows with distance. Ranges are our own design choices, marked [U]: a footstep carries volume x 1200u, a shot 2200u, a silenced shot 500u; placement error is 12% of the distance. A repeat of the same noise keeps the first fix while the new one falls inside its error, so the route does not jitter. A fix goes stale after 600 ticks (10 s).
- `bot.ts`: a bot with a fresh heard clue, no enemy in sight and no pickup to fetch follows the nav path to the node nearest the clue, then forgets the clue on arrival and goes back to roaming. A bot that sees an enemy more than 500u away and has no route to it fights straight (plain movement) instead of wandering off. Only sight and sound feed the hunt: no position is known any other way.
- Combat and fallback movement outside the nav follower now brake before momentum carries the bot off a floor (the follower's ledge guard). A 6v6 run had a bot run off the plateau lip and fall out of the world without it.
- `room.ts` calls `botHear` once per step with that step's events (the one line this slice touches in the room).
- Measured: with the enemy standing still out of sight at 11 spots in the CT half, a bot that hears shots every 40 ticks sees it after a mean 868 ticks, a bot that hears nothing after 1209 (ratio 0.72); the test asserts under 0.9. Near the T spawn the effect disappears (roaming passes the enemy anyway), so the claim is only for longer routes.

## Not yet
Combat movement (dodging, crouching, retreat), cover, a danger layer, difficulty levels, camping and round-start safe time (slice 4 and after).
