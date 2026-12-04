# 006 - Player-vs-player collision

Status: slice 1 (player boxes in the sim move trace) ported; slice 2 (stuck table) not ported, rig shows overlaps never resolve; client prediction slice pending. Rows: 1.133 (stuck push-out), 1.134 (standing on heads),
touches 1.135 (spawn telefrag, ported #126), 1.8 (fall damage), bots and nav.

Everything below marked [R] is source-read or recalled and not measured on the reference. Rig
questions are listed at the end; nothing here becomes VERIFIED until the rig says so.

## Why

Stock players are solid to each other, teammates included. The replica lets players walk through
each other and has no stuck handling. That breaks body blocking, standing on heads, door-way
jams and the stuck push-out, and it makes row 1.135 (spawn telefrag) the only place where bodies
matter at all.

## What the reference does (source: pm_shared.cpp, ReGameDLL_CS master)

Shared movement code (`PM_PlayerMove`, game and client run the same code):

1. Every hull trace in the movement code is `PM_PlayerTrace(start, end, PM_NORMAL, -1)`. The
   engine builds the `physents` list for the move: the world, brush entities, and OTHER PLAYERS
   as box physents (engine side, [R]: the player hull offset against the other player's bounding
   box). `-1` means no entity is ignored, so the trace hits the nearest of world and players.
2. `PM_CategorizePosition` traces 2u down. Ground is whatever that trace hit with normal.z >= 0.7:
   a player's top face counts, so a player can stand on another player. `pmove->onground` holds
   the physent index. [R] for the player-box top-face normal and exact top height.
3. `PM_AddToTouched` records each distinct entity touched (the trace's `ent`); the game later
   runs touch callbacks for them. Players hitting a player touch it.
4. `PM_CheckStuck` runs first in every move (not in noclip or movetype none):
   - `PM_TestPlayerPosition(origin)`: -1 means free, otherwise the physent index of what holds
     the player. Free: reset the per-player offset cursor, return not stuck.
   - Server only (no client-prediction pass): rate limit `PM_CHECKSTUCK_MINTIME` = 0.05 s per
     player. If checked more recently, return STUCK (the move is skipped for this frame).
   - `PM_StuckTouch(hitent)`: the game registers a touch with what holds the player.
   - Try ONE offset from the stuck table (cursor advances each call): `test = origin + table[i]`.
     If `test` is free: reset the cursor, and move the origin there only when `i >= 27`
     (table size 54 / 2); otherwise leave the origin (the move proceeds from a still-stuck
     origin this frame).
   - If the player is pressing jump, duck or attack AND the holder is a player: brute-force a
     push-out search over z in {0, 18, 36, 54, 72} x x,y in {-8, 0, 8}; the first free spot
     becomes the origin.
   - Otherwise return STUCK.
5. The stuck table (`PM_CreateStuckTable`) is deterministic, not random: 3 z, 3 y, 3 x nudges of
   +-0.125, then 8 corner nudges of +-0.125, then z in {0, 1, 6}, then y and x in {-2, 0, 2},
   then 27 combinations of x,y in {-2, 0, 2} with z in {0, 1, 6}. 3+3+3+8+3+3+3+27 = 53 entries
   in a 54 slot array (the last stays 0,0,0). Index order matters: the cursor walks it.
6. `PM_FixPlayerCrouchStuck(direction)` (duck and unduck) nudges the origin up to
   HalfHumanHeight steps in one z direction until free. It already applies to world geometry; it
   will now also see players.

## Replica today

- One trace choke point: `ptrace(c, from, to)` in `movement.ts` traces the BSP hull only. Every
  walk, fly, categorize, step and duck test goes through it. This is the seam.
- No stuck check, no player boxes, no touched list. Players are not in the trace, so
  `categorize` never grounds on a head.
- `Game.step` runs `stepPlayer` per player, in map order, each against the world only.

## Design

### Slice 1: player boxes in `ptrace` (rows 1.134 core)
- `PlayerMove` stepping takes an optional `others: PlayerBox[]` (position, ducked state), supplied
  by `Game` from the other ALIVE players as of the current tick. Dead players, spectators and
  players waiting for the round do not collide.
- Each box is an AABB: x,y +-16, z from origin-36 to origin+36 standing (origin-18 to origin+18
  ducked), expanded by the moving player's own hull per the engine's `Hull` box test. [R] The
  exact expansion for hull 1 against a player entity must come from the rig (see Q1).
- `ptrace` returns the nearer of the world hit and the nearest box hit, and tags the result with
  the box's player id. Everything downstream (clip, slide, step, ground) works unchanged.
- Order of resolution: players move sequentially in the engine, so a player later in the list
  sees the earlier players at their NEW positions. Keep the replica's per-tick player order and
  document it. [R] Which order the engine uses (player index) is checked at Q4.
- `categorize` grounding on a box top: sets `onGround` and a new `groundEntity` (player id).

### Slice 2: stuck check (row 1.133)
- Port `PM_CheckStuck` server path: rate limit 0.05 s, one offset per call, the 54 slot table
  built exactly as above, the `i >= 27` origin rule, the flailing push-out search.
- Needs a per-player cursor and last-check time on `Player` (sim state, replay-safe).
- `World`-only stuck (water exit, spawn overlap) uses the same function. The replica rarely ends
  frames in solid today, so most coverage comes from player-in-player cases: spawn overlap that
  1.135 does not telefrag away, and a player ducking or unducking into another.

### Slice 3: interactions
- **Spawn (1.135)**: 1.135 telefrags an occupant of a spot. Keep that. With collision in, two
  players spawned in one spot cannot overlap silently any more; the telefrag rule stays the only
  overlap source, and stuck handling covers the rest.
- **Fall damage (1.8)**: landing on a head grounds the faller on the box. Whether the fall check runs on a
  player-ground landing is unknown [R]: `PM_CheckFalling` keys on the ground state, which suggests
  yes, but that is not read or measured. Needs Q3 before any port.
- **Hit boxes / lag compensation**: the box used for movement is not the hit box. No change.
- **Bots and nav**: the nav graph is world-only. Bots now body-block each other. Add a bot
  unstick that treats a blocking player as an obstacle only after measuring how often it fires
  in the existing bot tests; do not tune nav in this work. Run the full bot suites in each slice.
- **Client prediction**: the client predicts with the same `stepPlayer`. It must receive the
  other players' positions per cmd tick from the snapshot it already has; prediction against a
  stale head position can mispredict on a head. Out of scope for the sim slices; the client slice
  follows, and until then the client predicts the world only (a known mismatch, to be listed on
  the rows).

## Tests (seams only)

- Red-first, per slice, through `stepPlayer` and `Game.step`.
- Slice 1: walk into a standing player and stop at the box face (distance pinned to the rig
  number); slide along it; stand on a head (grounded, `groundEntity` set, z pinned to head top);
  jump off a head; dead player does not block.
- Slice 2: table pinned entry by entry (generated, then asserted against the source order);
  cursor advances per call; rate limit blocks a second check inside 0.05 s; `i >= 27` rule:
  an escape at a low index leaves the origin where it was; flail search finds the first free
  spot in order.
- Mutation checks on the table values, the 27 threshold, the 0.05 s limit, the box heights and the
  z order of the flail search.

## Rig questions (builder)

Q1. Player vs player box distance: two players walk face to face. At what separation do they
    stop (centre to centre), standing vs standing, duck vs standing, duck vs duck? Does it differ
    in x and y?
Q2. Standing on a head: the z gap from the lower player's origin to the upper player's origin
    at rest, standing and ducked. Is the upper player `FL_ONGROUND`? Does a jump off a head give
    the normal jump velocity? Does the lower player feel anything (push, speed change)?
Q3. Fall damage on a head: drop a player from a known height onto a player; compare damage with
    a world landing from the same height. Same landing sound or event?
Q4. Two players move into the same space on the same frame: who is blocked, and does it depend
    on player index?
Q5. Stuck push-out: spawn B inside A (no telefrag). How many frames until free; which offset is
    taken (the origin delta per call); does a jump, duck or attack press speed it up to the
    18u search steps?
Q6. Does a dead body, or a player in observer mode, block anything? (Expected no.)
Q7. Teammates vs enemies: any difference in solidity at all? (Expected none.)

## Not in scope

Pushing players with doors or platforms, vehicle-style push, the VIP and hostage cases, and bot
nav changes.

## Measured: bot-on-bot jams (12-04, after slice 1)

3 simulated minutes of 6v6 bots, a "jam window" being a 2 s sample where a bot pushing forward moved under 4 units with another living player within 40: seed 3 had 4 windows in 946 bot-seconds, seed 11 had 37 in 982 (7.5%). The same seeds with players non-solid: 1 and 0. Bots body-block each other now and nothing unsticks them. Pinned as a tripwire in `packages/sim/test/bot-body-jam.test.ts` (ceiling 16%). A bot unstick belongs to the bot owner; no bot file was touched.
