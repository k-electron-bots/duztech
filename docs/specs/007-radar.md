# 007 - Teammate radar (row 1.92)

Status: spec. Product call: Karim said yes (Dec 4) to a 2D HUD corner radar that shows
TEAMMATES only, as in the reference game. Desktop only.

Labels: **[R]** read in the published reverse-engineered server sources
(`player.cpp` CBasePlayer::UpdateClientData radar block 7914-7955, called from PreThink at 4831, `multiplay_gamerules.cpp` 3510) or in the open-source
reimplementation of the reference client HUD (`hud/radar.cpp`, `WorldToRadar`, `Draw`).
Not measured on the stock reference server rig, so nothing here is VERIFIED. **[U]** our own choice:
the reference client is closed, art and sprite sizes are not read, and no reference art or texture is used.

## What the reference does

Server [R]:
1. Each living player runs a radar block every UpdateClientData (called from PreThink). It fires when `time > nextRadarUpdate`
   (strictly greater), then sets `nextRadarUpdate = time + 1.0`. At spawn `nextRadarUpdate = time`
   and `lastOrigin = (0,0,0)`.
2. When it fires, the player's origin is compared with `lastOrigin` (3D length). Only if the
   distance is >= 64 units is a `Radar` message `(entity index, x, y, z)` sent. `lastOrigin` is set
   to the current origin on every fire, whether or not a message was sent (so a player who drifts
   less than 64 u per second never updates).
3. The message goes only to OTHER LIVING players on the SAME team. Never to enemies, never to the
   dead. Full-state resync (`multiplay_gamerules.cpp:3510`) is [R] build-dependent: the team filter exists only under BUILD_LATEST_FIXES, otherwise all living players' origins are sent. `ForceClientDllUpdate` (player.cpp 6761) checks that the receiver is alive and on the same team but not that the subject is alive. Our replica sends no resync at all: [U], safe (no enemy info).
4. Teammate z is sent too (the client uses it for the above / below markers).

Client [R] (`hud/radar.cpp`):
1. The client stores the last received origin per player index. It draws between updates from that
   stored origin, so a dot is up to 1 s stale and does not follow the teammate smoothly.
2. Drawn for: every player who is not the local player, not dead, and on the local player's team.
   The radar is not drawn when the local player is dead or a spectator.
3. Mapping (`WorldToRadar`): `diff = obj.xy - self.xy`; `offset = viewYawRad - atan2(diff.y, diff.x)`;
   `radius = min(|diff| / 32, maxRadius)`; radar x = `radius * sin(offset)`, radar y =
   `-radius * cos(offset)` (screen y grows down, so straight ahead is up); radar z =
   `self.z - obj.z`. `viewYaw` is the local view yaw, so the radar rotates with the view.
   Distance beyond the edge pins the dot to the radar edge circle at the same bearing.
4. Marker by z: `|z| < 128` a square dot; `z <= -128` (teammate higher) the T glyph; `z >= 128`
   (teammate lower) the flipped T glyph. Teammate dot color is white (red only for a bomb carrier or
   VIP, both out of scope).
5. Not ported (no such system in scope): bomb, hostages, VIP, location text, radio flash, `cl_radartype`.

## What we build

- **[R]** server rule above, per-tick at 100 Hz: first fire is the tick AFTER spawn (strict `>`);
  **[U]** period 101 ticks, unmeasured (strict `>` on integer ticks; the reference float clock may make it 100, one tick
  of difference, unmeasured). Tolerance 64 u, 3D. Recipients: living same-team seats other than the subject.
- **[R]** client mapping, scale 32 u per radar pixel, z threshold 128, stale stored origin. Pixel sizes are [U]. Message coordinates are not rounded to 1/8 unit as the reference WRITE_COORD does (not modeled).
- **[U]** radar size 128 x 128 px, max radius 64 px (so 2048 u shows before pinning), top-left of the
  screen below the stats line, 8 px left margin (the reference draws at 0,0). The sprite size is closed-client data.
- **[U]** look: dark green translucent square with a thin border and faint crosshair lines, a small
  triangle at the center for the local player, white 4 px dots, our own T glyph drawn with two
  rectangles. No reference sprite or texture.
- **[U]** the top-left stats line (room, score, timer) sits ABOVE the radar (Karim, Dec 4: stats on top of the radar, not under). Stats at top 8 px (20 px line height, single line, nowrap), radar at top 32 px, F3 diag overlay at top 164 px below the radar; the stats stay when the radar is hidden. Radar mapping unchanged.
- **Divergence:** the reference draws a teammate with no radar message yet from a stale stored origin or (0,0,0). **[U]** ours does not draw it; a teammate with no radar message yet (a mid-freeze joiner before the first fire) is not drawn.
  The reference resync sends the stored origin on join; ours waits for the first fire (at most about 1 s).
- Event: sim `GameEvent` and protocol `NetEvent` gain `{ t: 'radar', id, team, pos }`.
  The room delivers it only to seats whose player is alive, on `team`, and not `id`. Enemy seats and
  dead seats never receive it.

## Information boundary

The snapshot already carries every player's position (existing behavior, unchanged). The radar adds no
new information for the enemy team: radar events are never sent to enemy seats, and the radar message
carries only teammate positions. Nothing new about enemies is sent to anyone. The test at the room
seam pins that an enemy seat gets no radar event and that a T seat's radar events name only T players.

## Seams (the only places tests live)

1. **Sim**: `radarStep` (pure rule: cadence, tolerance, last-origin update) and `Game.step` events
   (emitted for living players only, carrying the team). Catches: wrong cadence, tolerance drift,
   dead players emitting. Misses: delivery.
2. **Room**: per-seat delivery of `radar` events. Catches: enemy leak, dead recipients, self echo.
   Misses: client drawing.
3. **Client**: `worldToRadar` and `radarMarkers` (pure). Catches: rotation sign, scale, clamp, z glyph
   thresholds, filtering of dead, enemy, self and unknown. Misses: the pixel look (checked by a browser
   play session screenshot, not by a test).

## Rows

1.92 Radar: REPLICA PORTED after merge, independent verification pending; server rule and client
mapping [R] (not rig-measured, the reference client mapping comes from an open-source reimplementation
and not the closed original), sizes and look [U].
