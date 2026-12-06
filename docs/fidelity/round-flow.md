# Round flow (spec)

Status tags: VERIFIED = measured on the stock reference server binary (private
rig harness, tier A). [R] = read from published reverse-engineered server
sources (tier B). CAVEAT = measured but the rig setup could distort it; needs a
real-client confirmation.

## Ruling (owner, Dec 3)

Match the reference round flow exactly: rounds, freeze time, round timer,
elimination, spectate when dead. NOT deathmatch: the interim 3s respawn is
removed. ONLY the buy phase / economy is skipped. Survivors keep their weapons
into the next round as in the reference; dead players get the default loadout.
Ammo reset behavior is what the reference does (measured below), not a guess.

## State machine

```
GAME_COMMENCE (first join) --> FREEZE --> LIVE --> (elimination) --> ROUND_END_DWELL (5.0s) --> FREEZE --> LIVE --> ...
```

### Game commence

- The round loop starts when the first player joins ("Game_Commencing",
  TerminateRound draw after the restart delay, then the first real round) [R].
- The game-commencing/restart transition genuinely measures 3.0166s on the rig
  (roundflow control fixture, kill -> respawn across a restart) - a different
  transition from the elimination round-end dwell below, which is 5.0s.

### Freeze period

- mp_freezetime, default 6s [R]. Players are already spawned at their team
  spawn points; movement and firing are blocked; weapon switching is allowed
  [R]. HUD timer shows the round time counting from the start of freeze [R].
- RIG LIMITATION: the rig's fake clients bypass the freeze movement block
  (measured 0.02s resume with mp_freezetime 6), so the block itself is [R]
  until a real-client check confirms it.

### Live round

- mp_roundtime, default 5 minutes [R].
- TIME EXPIRY DOES NOT END THE ROUND on the arena. VERIFIED on the binary:
  with mp_roundtime 0.06 (3.6s) the round ran past 23s with no restart.
  Source confirms: the expiry branches only fire for bomb / hostage / VIP /
  escape scenarios, and the map has none of those entities. Play continues
  until elimination. (Timer display behavior at 0:00 is a client detail [R].)
- Refined mechanism (judge decompile walk, [R], multiplay_gamerules.cpp:3027-3112):
  on an objective-less map the expiry check falls through to
  m_fRoundStartTime = time + 60, re-arming in 60 s steps until elimination.
  The 60 s cadence is unmeasured and unobservable on the arena (the HUD clock
  floors at 0:00, VERIFIED above), so the port runs no expiry check at all -
  observationally equivalent here. Cvar clamps [R]: mp_roundtime x60 clamped
  to [60, 540] s (port constant 300), mp_freezetime clamped to [0, 60] s
  (port constant 6). On maps WITH scenario entities, expiry ends the round:
  bomb -> CT win, hostage -> T win, escape -> CT, VIP -> T (not ported: the
  arena has no scenario entities).

### Elimination (the only win path)

- All players of one team dead -> the other team wins the round
  (ROUND_CTS_WIN / ROUND_TERRORISTS_WIN), team score +1; the check runs per death
  event, so the FIRST team emptied loses (no draw; row 1.167). ROUND_END_DRAW only when a team has no members and nobody is alive, on a death or disconnect event, no score (row 1.186). The check also runs in freeze (a freeze-time suicide can decide the round). There are no bomb, hostage, VIP or escape win
  paths (no such entities exist in the map - coverage map list 2).

### Round-end dwell

- Kill of the last enemy -> round restart in 5.0s. VERIFIED (row 1.102, judge
  ruling 12-05): ReGameDLL ROUND_BEGIN_DELAY 5.0f (both build flavors) and
  mp_round_restart_delay default 5 agree with the natural-elimination rig
  capture (5.0167s death-to-respawn, roundflow-natural fixture). The old
  2.9-3.0s captures (round-obs2, round-freeze2/3, round-loadout) are retired
  as game-commencing/restart-flavored artifacts; that transition genuinely
  measures 3.0166s and is documented under Game commence.

### Round restart

- ALL players respawn at their team's spawn points, including survivors.
  VERIFIED (survivor teleported from the west corridor to an east-side spawn;
  positions match the map's spawn entities).
- Freeze period begins at restart [R].
- Ground pickups (20 rifle + 12 sniper placed items) respawn each round [R;
  per-round respawn behavior on the binary: rig-check pending].
- Dropped weapon boxes, decals and corpses are cleared at restart [R].

## Carry-over rules

### Survivors (alive at round end)

- Keep the held weapon WITH ITS CURRENT CLIP (not refilled). VERIFIED (M4A1
  clip 24 carried across the restart).
- Reserve ammo: measured ZEROED on the rig (250 -> 0). CAVEAT: the rig set an
  artificial reserve and its bots spawn outside the normal round flow; the
  source path (survivors skip the default-items reset) suggests reserve should
  carry over. CONFLICTING EVIDENCE - real-client confirmation required before
  implementation. Do not implement from the rig number alone.
- Health/armor: full reset to 100hp at respawn (spawn is a fresh respawn for
  everyone); armor carry-over [R] pending the armor lane.

### Dead players

- Respawn with the default loadout [R]: knife-equivalent melee + team sidearm
  (west team: USP-class; east team: glock-class) with default reserve ammo
  (two spare magazines' worth per the source).
- CAVEAT: the rig observed respawn with NO weapon, which contradicts the
  source - the rig's bots were spawned outside the normal round flow, so the
  default-items path likely never armed them. Real-client confirmation
  required; implement from the source behavior [R], not the rig artifact.

## Death and spectate

- On death: brief death cam at the death spot, then observer mode [R].
- Default observer mode: locked chase cam; fire cycles chase/free modes;
  mp_forcechasecam / mp_forcecamera restrict choices [R].
- Dead players stay spectators until the next round's freeze period. No
  mid-round respawn. (Removes the replica's interim 3s respawn.)

## No economy (owner ruling)

- No buy menu, no money, no kill/loss rewards. Weapon access = spawn loadout +
  ground pickups only.

## Cvars

| Cvar | Default | Status | Note |
| --- | --- | --- | --- |
| mp_freezetime | 6 | [R] | freeze movement block not rig-verifiable |
| mp_roundtime | 5 | [R] + VERIFIED inert | expiry does nothing on this map (no scenarios) |
| round-end dwell | 5.0s | VERIFIED | source + natural-elimination capture agree; old 3.0s captures retired |
| mp_timelimit | 0 | [R] | map never rotates |
| mp_maxrounds / mp_winlimit | 0 | [R] | endless rounds |
| mp_autoteambalance / mp_limitteams | 1 / 2 | [R] | mp_limitteams ported; mp_autoteambalance ported as an opt-in host setting, off by default (row 1.175) |
| mp_friendlyfire / mp_tkpunish | 0 / 0 | [R] | assumed off |

## Implementation notes (TS sim)

- Round states as explicit sim states with tick-based timers:
  freeze (6s) -> live (timer display only) -> dwell (5.0s) -> freeze.
- Elimination check on every death event, in processing order; first team emptied loses (row 1.167).
- Restart procedure: teleport every player to a team spawn point (spawn
  selection = the reference's spawn-pick logic, see coverage row 1.44),
  reset health, apply carry-over rules above, respawn ground pickups, clear
  dropped weapons.
- Spectate: on death assign chase-cam on a living teammate; cycle on fire
  input. (Client rendering detail; sim only needs the spectate assignment.)
- Kill feed / round win banner copy from the reference's message set [R].

## Open confirmations (real-client checks, harness problem)

1. Freeze-period movement/fire block (source-only today).
2. Survivor reserve ammo: rig says zeroed, source path says carried.
3. Dead-player default loadout: rig says none (artifact), source says
   sidearm + melee.
4. Freeze-time firing block and HUD timer behavior.

## Implementation status (PR for #19)

Ported: state machine (freeze -> live -> dwell -> freeze), elimination as the
only win path checked per death (first team emptied loses), 5.0s dwell, all-player teleport,
survivor carry-over, default loadout for the dead, per-round pickup return,
freeze movement/fire/reload block (aim and weapon switch allowed), no mid-round
respawn except a first-time joiner within 20 s of the end of freeze (row 1.187), client death cam (3s, INTERPRETATION) then chase cam on a living
teammate (fire cycles), round-end banner, HUD clock.

Choices to revisit:

- Reserve ammo carry-over: UNVERIFIED, one function (`carriedReserve`, packages/sim/src/game.ts). Currently carries.
- Rest of a survivor's inventory (beyond the held weapon): INTERPRETATION, all weapons kept.
- Armor/helmet: RULED by Karim 2026-12-04, see row 1.171: kevlar (armor 100, no helmet) for every default loadout, survivors keep what they carry.
- Dead-player loadout and the freeze block are source-derived [R], not rig-verified.
- mp_friendlyfire not touched. Team auto-balance is an opt-in room setting (row 1.175).
- Chase cam distance/height and death cam length: INTERPRETATION.
- Mutation check: `python3 scripts/mutation-check.py`. Screenshots: docs/qa/round-flow.
- If a team fully disconnects the round stays live (nobody to decide against); a player who then joins that team inside the 20 s respawn window (counted from freeze end) spawns alive and the round goes on (row 1.187); after the window they wait for the next round. The reference restarts the game when a team empties; not ported.
- A button held through the freeze counts as a fresh press on the first live tick (previous-input state is not updated while frozen). INTERPRETATION.

## Spawn kevlar [U] (row 1.171)

Reference: no armor at spawn (a player buys it). Replica: no buy phase, so every default loadout gets Kevlar, armor 100,
no helmet. Round-start survivors keep the armor and helmet they carry (source: CBasePlayer::Spawn resets armor and kevlar only when !m_bNotKilled, player.cpp:5806; a survivor has m_bNotKilled set).
Earlier the replica gave armor 100 plus a helmet to everyone; the helmet is gone. Pinned in `spawn-kevlar.test.ts`.
