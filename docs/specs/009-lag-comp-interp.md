# 009 Lag compensation and interpolation

Status: S1 to S3 implemented in #219 (12-04), replica ported, independent verification pending, not played live. Ledger rows 1.72, 1.73, 1.93 (netcode). Parity target is the stock client defaults; the
engine side (sv_unlag, ex_interp) is closed code, so most of this is [R] public defaults and [U] interpretation, never
VERIFIED. Labels stay "replica ported, independent verification pending, not played live".

## Where we are (read from the code, 12-04)

- Server (packages/room, packages/sim): sim 100 Hz. Snapshot every 5 ticks (SNAP_EVERY, room.ts:47) = 20 Hz.
  Shot resolution rewinds hitboxes to the shooter's claimed `viewTick`, clamped to
  `[tick - cap, tick]` with cap = measured RTT/10 + INTERP_TICKS (10) + 3 slack, at most LAG_COMP_WINDOW_TICKS (60);
  16 ticks until the first pong (room.ts:176, game.ts:808). Tests: sim/test/lag-comp.test.ts.
- Client (apps/client/src/main.ts): INTERP_MS = 100. Other players are drawn at `now - 100 ms` by lerping between the
  two buffered snapshots (`interpolated`, main.ts:819). The shot's `viewTick` is `lastSnap.tick - 10` (main.ts:801).

## Gaps this spec closes

1. The snapshot buffer is stamped with client ARRIVAL time (main.ts:328). Network jitter bends the timeline: a late
   packet makes an enemy drift slow then catch up. Source of truth is the server tick. Use a tick timeline:
   `serverTimeMs = snap.tick * 10`, mapped to the local clock by a smoothed offset.
2. Yaw is not interpolated (`yaw: pb.yaw`): enemies turn in 50 ms steps. Interpolate along the short arc.
3. When the render time passes the newest snapshot (loss, stall) the avatar freezes on the last snapshot and then
   jumps. Decision (Main, 12-04: match the engine, record the row): linear extrapolation
   for at most 25 ticks (0.25 s), then hold. The engine is closed, the 0.25 s figure is the Source
   cl_extrapolate_amount default, so it is [U] (row 1.195).
4. `viewTick` is derived from the newest snapshot tick, not from the tick actually drawn. It should be the server
   tick of the render time (`renderTick`), so the shot is judged against what was on screen.
5. `interpolated` lives inside main.ts and has no tests. Extract to `apps/client/src/interp.ts`, pure and tested.

Out of scope: client prediction of other players, UDP, packet format, changing INTERP_MS (row 1.72 pick, 0.1 s kept).

## Slices (each: red test, granular commits, deploy, then the clip)

- S1 `interp.ts`: tick-timeline buffer + `sampleAt(renderTick)` with yaw arc lerp, 300 u teleport guard (kept), hold
  rule. Pure tests with literal ticks (boundaries: exactly on a snapshot, between, 1 tick before the first, past the
  newest by 1/25/26 ticks).
- S2 client wiring: replace arrival-time stamping and `interpolated`; offset smoothing with a literal clamp.
- S3 `viewTick = renderTick` as a pure function, tested; server cap unchanged. Add boundary pins on the room cap
  (RTT 0/10/590 ms, unmeasured 16, window 60) next to lag-comp.test.ts.

## Demo scenario for the recorder (Playwright, desktop, live build)

Two clients in one room, one with CDP network throttling at 100 ms latency and 30 ms jitter.
1. Client B strafes left and right across the arena at full speed for 10 s.
2. Client A (throttled) watches B. Expected: B's motion looks even, no stalls then catch-up; B's turning is smooth.
3. A fires the AWP at B's chest while B strafes. Expected: hits register where B was drawn at the click.
4. Drop A's connection for 300 ms (offline then online). Expected: B keeps gliding on its last velocity for up to a quarter second, then holds, then resumes without a long jump.
Clip is hosted by the changelog agent and linked here by URL once recorded.

Demo clip: (pending. The recorder replays the scenario above on the live build after the deploy; the changelog agent fills in the URL.)

## Remote avatar spawn boundary

When a received snapshot carries a remote player's `spawn` event, the player's visible avatar starts at the pose in that snapshot. Delayed render samples must not use poses from before that boundary, even when the two positions are close or the player survived the previous round. Normal interpolation resumes between poses from the new life. The viewer's aim label uses the same remote pose. Keep local prediction, spectator camera, snapshot timing, and server rewind unchanged. Test against a real room round transition driven by normal input commands and compare the delayed pose to the first new-life snapshot.

## Continuous correction of the presentation clock

Snapshot arrival should not itself shift a displayed remote pose. Keep the 5 ms correction limit but apply the bounded correction over one nominal 50 ms snapshot period. A new packet begins from the offset already reached, including when packets arrive together. The avatar, spectator sample and aim label use the same fractional render tick for a frame. The outgoing view tick uses the same mapping and 100 ms delay, floored for the wire. No change to snapshots, prediction, server rewind policy, spawn boundaries, or the extrapolation cap.

## Remote vertical extrapolation during a packet gap

For the remote avatar and matching aim-label sample only, extrapolate Z using the newest received vertical velocity when that pose is grounded, rather than deriving it from the last two positions. A stair step or landing can change position without leaving vertical velocity, so the earlier method could keep moving the avatar up or down after that change. Airborne and horizontal extrapolation, the 25-tick cap, the 100 ms buffer, interpolation between received poses, spawn and teleport handling, spectator sampling, and the server rewind path stay as before. This is still linear prediction during a gap: it cannot know about a step, jump, collision, or landing not yet received.
