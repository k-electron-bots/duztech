# 004 Bot navigation and roaming

Bots obey the same movement rules as players and know nothing a player could not see or hear. This spec covers the first three slices of the bot rework.

## Slice 1: nav graph (PR 86)
- `packages/sim/src/maps/arena-nav.json` is generated offline by `NAV_GEN=1 npx vitest run test/nav-gen.test.ts` (about 50 s). It floods a 32u lattice from the spawns using the real movement code, with walk, jump and crouch-jump edges.
- Nodes that touch a lip are risky: the cost is 25x and bots walk them slowly.
- The only link between the two halves is the jump from the stair top to the plateau. It is generated to land from start offsets of 3u at run speeds 210, 230 and 250, and the follower launches only from within 4u, standing still.
- Tests: every spawn reaches every other, pickups reachable both ways, strongly connected, and a real-movement walk of 24 spawn pairs at run speeds 210 and 250 that must all arrive.

- Follower: on the way to a jump edge's launch node it hops now and then to clear a snag. The hop only runs when the bot is barely moving (speed 20u/s or less) and there is floor 60u ahead. A hop at walking speed carried a bot off the z=224 plateau into the void.
- Follower, void falls [U]: the same speed-and-floor rule gates the stuck hop on a walked edge. A jump edge run starts only from a standstill (12u/s or less, on the ground) at the launch tick: a hit between the settle check and the press (the reference's large-flinch knockback) stands the run down. A jump edge in flight is never restarted by a moving goal and is never taken over by combat movement; the follower finishes it. If a hit knocks the bot in the air (a one-tick horizontal speed change over 60u/s), it predicts where it lands at the target's height and brakes or counter-strafes when that is more than 10u past the target. Dodge and stuck-hop jumps need floor in all 8 directions out to 120u and no water out to 240u.
- Known residual [U]: void falls are rare, not proven impossible. Historical (before #129, on the main of that time): a sweep of seeds 41 to 160 (skill 0.6 and 1.0, 40 simulated seconds) had 6 falls in 240 runs (main before #119: 38 of 240). Measured on the #126 branch with #129 applied: 0 falls in the same 240 runs, and 0 in the 80 runs of seeds 1 to 40, which the in-world test pins. The remaining known causes were a bot knocked in flight on a jump edge and a free fall outside a jump edge. Seed 35 at skill 0.6 on the #126 branch fell inside a jump edge: a long-range hit knocked the bot in flight, the in-air brake left it predicted 6.3u past the node (inside the old 10u margin), and a second hit carried it off the 10u of floor behind the node. AIR_OVERSHOOT is now 3u [U]: chosen with margin below the traced 6.3u, not tuned (values 0 to 6 all pass the in-world test).
- The standstill rules cost idle ticks: a bot with speed over 12u/s, or not on the ground, at a launch node waits (forward 0) before it starts the run, and a hit at the press tick sends it back to settle. `test/nav-jump-tally.test.ts` pins the offline all-edge tally (7942 land, 56 lost), the same as before the fix.

## Slice 2: roaming
- `botroam.ts`: roam waypoints are one safe (non-risky) node per 192u cell and floor level. A bot with no enemy in sight picks a waypoint by weighted draw: places it has not visited lately are preferred, and so are nearer ones (the weight falls with route cost; waypoints under 250 cost are skipped). It follows the nav path to it, then picks another.
- A bot no longer tracks an enemy it cannot see. The old fixed fallback goal is gone. Unarmed bots still route to a free primary pickup over the nav graph.
- Measured (not a reference-game fidelity claim): a lone bot tours 36.6, 43.6 and 47.1% of the waypoints in 5 simulated minutes (floor 33%); no spawn pair has line of sight, first sight comes around tick 81 (about 300u out) and the first kill in 6v6 lands at 4.4 to 7.0 s. Tests pin floors below the measured minimum.

- Known limit: in 6v6 runs bots enter the water pool in every seed, always while fighting (combat strafe or backpedal off the bank, longest stay 13.7 s). Roam-only bots stay dry. Slice 4a adds a combat-movement guard: a dry bot holds still instead of stepping into the water (a probe 30u and 60u ahead of its command). 8 seeds of 6v6 for 40 s now give 0 wet ticks (1663 before).

## Slice 3: hearing and hunting
- `botsense.ts`: a bot hears enemy footsteps and shots through walls, within range, and places the sound with an error that grows with distance. Ranges are our own design choices, marked [U]: a footstep carries volume x 1200u, a shot 2200u, a silenced shot 500u; distance is measured in 3D; placement error is 12% of the distance in x and y only (z is exact). A repeat of the same noise keeps the first fix while the new one falls inside its error, so the route does not jitter. A fix goes stale after 600 ticks (10 s).
- `bot.ts`: a bot with a fresh heard clue, no enemy in sight and no pickup to fetch follows the nav path to the node nearest the clue, then forgets the clue on arrival and goes back to roaming. A bot that sees an enemy more than 500u away and has no route to it fights straight (plain movement) instead of wandering off. Only sight and sound feed the hunt: no position is known any other way.
- A bot fires only while its commanded yaw is on its target, so a hunting bot that sees an enemy while following a path does not fire down the path. The dead `seen` memory and `freshestClue` were removed; `freshHeard` is the one reader of the heard clue.
- Combat and fallback movement outside the nav follower now brake before momentum carries the bot off a floor (the follower's ledge guard), and a bot whose command would step it onto no floor holds still, so a slow or standing bot cannot walk off a lip either. A 12-seed 6v6 test with hearing wired like the room pins both. A 6v6 run had a bot run off the plateau lip and fall out of the world without it.
- `room.ts` calls `botHear` once per step with that step's events (the one line this slice touches in the room).
- Measured: with the enemy standing still out of sight at 11 spots in the CT half, a bot that hears shots every 40 ticks sees it after a mean 868 ticks, a bot that hears nothing after 1209 (ratio 0.72); the test asserts under 0.9. Near the T spawn the effect disappears (roaming passes the enemy anyway), so the claim is only for longer routes.

## Slice 4a: attack movement
- `botattack.ts`, parity with the [R] attack rows [U numbers]. A fight is a run of ticks with the enemy in sight (a gap over 20 ticks starts a new one). Rolled once per fight: dodge (chance 0.8 x skill, doubled with a knife, capped at 1) and crouch-hold (50% beyond 750u, else 10%, only if not dodging; the enemy is in sight so the clear-trace condition holds). A crouch-hold lasts the whole fight and stands still: no slide, no jump, no forward or back, at any range, and it does not hand over to roaming. A dodging fight picks a new move state every 0.3 to 1 s that never repeats the one before: slide left, slide right, or (first state only, skill above 0.5, a third of the time, bot moving) one jump press. No dodging beyond 2000u or while the enemy faces away (its view is not within 90 degrees of the bot). Range band (bots under skill 0.66 only): close in beyond 525u, back off inside 275u, hold between; a bot at skill 0.66 or more has no band. Beyond 500u the plain forward run still closes in unless crouch-holding.
- Not ported, unverified: WANT_RANGE 400 against the reference game's combat range. Bots at skill 0.66 or more do not back away, which follows the relayed row.
- Not yet: target switching beyond nearest-visible.
- Retreat [U, shaped by the [R] rows]: a bot that has kept the same enemy in view for 7 to 10 s backs away for 3 to 15 s, once per fight (the pin timer restarts when sight is lost for a full fight gap). A bot that sees more enemies than itself plus teammates within 800u, and has skill under 0.5, backs away at once for 3 to 15 s, once per fight. Backing away overrides the nav handoff for far enemies, ends a crouch-hold, and it keeps firing.
- Ambush [U]: when the enemy slips out of sight, a third of the time the bot stands still (no crouch, no stuck-hop) for 3 to 15 s instead of roaming. Crouching there made a bot hop when it stood up at the pool edge (issue 110), so ambush stands. A kill ends the fight with no ambush roll (the reference stops attacking once it is aware of the death, before its ambush branch). Death clears the fight, retreat, ambush and route state.
- Deviations from the reference attack code, each a deliberate [U] choice, replica ported and not independently verified:
  - Coward: the reference rolls a per-fight aggression check; we use skill under 0.5 as a stand-in [U substitute], since bots here have no aggression value.
  - The reference has a third retreat clause (outnumbered by 2 or more with aggression under 1); ours has the outnumbered clause above only.
  - The reference paths to a retreat spot; ours backs straight up.
  - The reference ambush hides at a nearby retreat spot (200u) only if one exists; ours stands in place.
  - The reference repeats the retreat after its timer while the pin holds; ours is once per fight.
- Target switching needs no code: a bot always targets the nearest enemy it can see.

## Slice 4b: safe time and camping
- `botcamp.ts` [U numbers, shaped by the [R] rows]. Safe time: for 15 + 5 x aggression seconds after the freeze ends, a bot that sees nothing holds its knife (slot 3), then goes back to its gun.
- Camping: once per round, a bot carrying a sniper-class primary camps with 10% chance. It picks a roam waypoint within 2000u route cost (at least 150u away) where at least half of 12 horizontal 600u sight lines are blocked, walks there, then stands still (no crouch, no stuck detection) for 10 to 30 s. Any fight ends the camp. Equivalent on the current arena: a range above 2000u, since covered waypoints jump from 1655u to 13331u.
- A stationary hold (ambush or camp) does not run the stuck-hop, which would send a bot into the pool.
- Jump and water guards are in slice 4a above.

## Slice 4c: danger layer and route cost
- `botdanger.ts`, source-confirmed [R] (read from the reference bot source, public ReGameDLL). Each team keeps a danger value per nav node. Decay is linear, 1/120 per second, clamped at 0 [R]. A death raises the death node by 1.0 and spreads to nodes within 500u by 1.0 x distance/radius, so farther nodes get more, as the source does; no cap [R]. Route cost for a bot of that team: edge length x (1 - 0.95 x aggression) x 100 x danger at the far node entered, added to the edge cost [R].
- Deviations: our floor filter [U]: nodes more than 48u in z from the death get no danger, but the search passes through them (our nodes stand for areas, and the search follows outgoing edges). Only a bot death raises danger, as in the source [R]; the source does the same for its own team only, and the deviation of counting human deaths is not taken. The death position is the kill event, never an enemy position.
- A route that cannot avoid the danger still goes: the penalty is extra cost, never a block. It applies to hunt routes, waypoint draws and chase routes, all through `roamStep`.
- Knowledge: a team learns the place a bot teammate died (the kill event), never where an enemy stands now, so no sight or sound rule is bypassed.
- Not done: drop-down cost from fall damage, and teammate crowding cost. Both are in the relayed rows and need the damage model per edge; they come with the unstick work, since both concern bots sharing a path.
- Hit hold [U]: for 60 ticks after a bot loses health, its follower does not start a jump edge run (it waits on the launch node; a run already in flight is untouched). A hit in flight pushes a bot 50 to 120 u/s and the air brake cannot undo it: in-world seed 24 (skill 1) fell off a plateau-lip jump after three hits once the source danger constants changed the trajectories. The reference bot has no jump edges (checked cs_bot.cpp TakeDamage, which only sets the attacker and panics, and Jump), so there is nothing to port; this rule is our own.
- Hop floor ring [U]: the stuck hop (launch-node snag and walked-edge) now needs floor under every 30u step out to 180u in 8 directions, not one probe 60u ahead. Two long-range hits in flight drifted one hopping bot 138u over a gap that a 3-point ring (60, 120, 180u) missed (in-world seed 1 once the danger layer changed trajectories). Measured: 0 falls in 240 runs (seeds 41 to 160, skills 0.6 and 1.0, 40 simulated seconds) and seeds 1 to 40 clean at both skills.

## Reference rows for later slices
All rows are [R]: relayed from a judge's read of the reference game's bot source, unverified. Port behavior and numbers only. There is no oracle for difficulty, so our own tuning decides. Not implemented yet unless the slice list says so.

| Area | Row |
| --- | --- |
| Hearing ranges | short 1000, normal 2000. Fire is high priority. Knife and small SMG are short. Rifle and pistol are short when silenced. Sniper rifle and grenade are heard everywhere. Footsteps, reload, zoom, empty click, landing: 1100 low priority. Breaks and doors: 1100 medium. |
| Hearing placement | Error radius 400*dist/2000, snapped to the nearest nav point. |
| Investigate | Check every 0.25 s. Ignore noises over 120 vertical units away. Nav travel under 1500. Chance = 1 - dist/2000 + 0.05 per friend (bonus capped at 0.5). |
| Gunfire look | Gunfire heard within 0.5 s at high priority and in view: look at the noise for 1-2, 2-5 or 5-15 s. |
| Vision | Bot attends the enemy as it was one reaction time ago (0.3 s default). Notice chance 0.5+0.5*skill. First-sighting aim penalty: turn = abs(yaw delta)/180, accuracy = skill/(1+turn). |
| Aim | Focus factor cap 0.75. Max offset = range*(fov/90)*0.1. Offset re-rolled every 0.25-1 s. Smoothing 0.1. |
| Fire | Wait for attack plus a surprise delay. No fire while reloading. Sniper waits until standing, zoomed and view still. Knife range 75. Pistols 0.15-0.4 s between shots. Rifles spray under 400; else bursts of 0.15-0.5 s, 0.3-0.7 s beyond 800. Sniper zoom: none at 300 or less, far zoom beyond 1500. |
| Hunt | Target nav area (size 150 or more) unseen longest, by safest route. Retarget on reach or stall. Give up after 30 s. Needs per-area last-seen times. |
| Hide and camp | Safe time at round start 15+5*aggression s. In deathmatch bots do safe time (knife out, run), then hunt. Sniper carrier camps 10% of the time: hide spot within 2000, hold 10-30 s. |
| Attack | Dodge chance 80*skill (x2 knife); states steady, slide left/right, jump; 33% first dodge if skilled and moving; new state every 0.3-1 s; no dodge beyond 2000. Crouch-hold 50% if enemy over 750, else 20*(1-aggression)%. Retreat if pinned 7-10 s, or outnumbered and cowardly (timer 3-15 s). Move forward if too far, back if too close, with 125 hysteresis. Scope wait 0.2+reaction. Sniper min range 310. If the enemy is lost and a visible attacker hit the bot in the last 3 s, switch target. 33% ambush for 3-15 s after losing the enemy. |
| Path cost | Safest = dist + dist*(1-0.95*aggression)*100*areaDanger(team). Crouch areas x5. Drop cost 100*fall_dmg^2 above pain tolerance, forbidden if lethal. Teammate crowding 50000*n/avgAreaSize. Danger layer rises where teammates die, then decays. |

## Not yet
Combat movement (dodging, crouching, retreat), cover, a danger layer, difficulty levels, camping and round-start safe time (slice 4 and after).
