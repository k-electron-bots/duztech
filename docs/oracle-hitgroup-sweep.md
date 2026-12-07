# Hit-group vertical sweep (DUZHIT), stock rig f14d86f6

Label: VERIFIED measurement, one shot per cell (no repeats), 6 u steps. I do not derive bounds here; the table is what the binary logged. Fixtures: `packages/sim/test/fixtures/oracle/hitgroup-sweep/`.

## Rig and setup
- Build: ReGameDLL 1f16a7f + rig hooks, cs.so md5 f14d86f69e5c18639afce1e541eb74cc (DUZHIT = rig hunk 35, read-only, in TraceAttack, logs before damage scaling). Map aim_duztec. DUZ_TRACE unset (clobber audit: `oracle-trace-clobber-audit.md`).
- Shooter ent 1: replay bot placed with DUZ_SETPOS at (-1152, -896+range, -27.9688), looking -y (yaw -90), standing, usercmd rows `0,0,0,btn,pitch,-90,10`, one shot per 135 rows (1.35 s), first shot row 300, pitch recomputed per shot as atan2(16.97 - dz, range) (eye offset 16.97 above origin, as in the melee captures). Victim ent 2 pinned by DUZ_V2_POS=(-1152,-896,-27.9688), DUZ_V2_PITCH=0, DUZ_V2_HP=100000, bot_stop 1. Victim yaw 90 (facing the shooter), 45, 0 (profile). Ranges 320 and 800 u. dz -30..+6 in one run (7 shots), +12..+42 in a second run (6 shots).
- Weapon state set and recorded: shooter holds the spawn glock18 (wid 17, semi-auto), `DUZ_WSTATE=0`; the DUZWSTATE line in each run log shows `old=0 new=0`. Runs use `DUZ_T0=24` so the replay latches after the round restart at about t 23 s.
- DUZHIT damage (`dmg`) is the damage before the hit-group multiplier (20 at 320 u, 15 at 800 u for every group), so it carries range falloff only. The victim's hp is topped up every frame, so post-multiplier damage is not recoverable from these runs. Multipliers are covered by the 12-05 USP set.
- Victim sequence logged on each hit: vseq 19, gaitsequence 1, constant across all rows.

## Why 320 u, glock, T0 24 (dead ends, recorded)
- A scout at 300 u was switched to the pistol by the bot AI [S] (cs_bot_attack.cpp:314-321, sniperMinRange 310), so the range is 320.
- The sim round restarts about 3 s after the second bot joins (about t 23 s): it respawns the shooter at the spawn point with the default loadout. The first attempts (replay latched at t 19) lost the setpos and the given weapon mid-run. DUZ_T0=24 fixes that.
- USP via DUZ_GIVE was not fireable until its deploy delay (nextattack about 2.3 s after the give); the glock (no give) at row 300 avoids it.

## Result (hit group id, end z relative to victim origin, by aim dz)
Hitgroup ids: 1 head, 2 chest, 3 stomach, 4 left arm, 5 right arm, 6 left leg, 7 right leg. Every "not hit" below means not hit at the 6 u step with this spread; it does not mean the group is absent in that band. Example: head reads not-hit at 320 u yaw 90/45 while 800 u hits head at +19.5; at 320 u aim +18 hit an arm at +16.3 and +24 missed, so the grid probably stepped over the head. Full table: `hitgroup-sweep.csv`. Actual end z differs from the aim dz by a few units (spread and punch; at 800 u about -3.5 u low), so read the end z, not the aim.

| range | victim yaw | legs (6) end z | stomach (3) | chest (2) | arms (4 = left, 5 = right) | head (1) | no hit (aim dz) |
|---|---|---|---|---|---|---|---|
| 320 | 90 | -30.1 .. -7.1 | -1.6 | not hit | 4: +5.0, +10.7, +16.3 | not hit | +24 and up |
| 320 | 45 | -30.2 .. -7.1 | -1.5 | not hit | 4: +4.9, +10.6, +16.3 | not hit | +24 and up |
| 320 | 0 | -30.2 .. -7.1 | -1.5 | +4.6 | 4: +10.6, +16.3 | +22.1 | +30 and up |
| 800 | 90 | -33.5 .. -4.3 | +1.6 | not hit | 4: +7.8; 5: +13.7 | +19.5 | +30 and up |
| 800 | 45 | -33.5 .. -4.3 | +1.6 | not hit | 4: +7.8, +13.6 | +19.5 | +30 and up |
| 800 | 0 | -33.5 .. -4.3 | +1.6 | not hit | 4: +7.7, +13.6 | +19.5, +25.5 | +36 and up |

Chest was hit in 1 of 6 cells (3 yaws x 2 ranges; 12 runs): 320 u, yaw 0, end z +4.6; in the other sweeps the shot in that band hit an arm group. Left arm takes most of the +5..+16 band; a right-arm hit appears once (800 u, yaw 90, +13.7). Highest head hit: +25.5 (800 u, yaw 0). Lowest aim with no hit: dz +24 at 320 u yaw 90/45, +30 at 320 u yaw 0 and at 800 u yaw 90/45, +36 at 800 u yaw 0.

## Counts
78 shots in 12 runs; 59 recorded hits, 19 no-hit shots (all above the head or arm band). Groups hit: head 5, chest 1, stomach 6, arms 14, legs 33.

## Limits
- Chest is shadowed by the arm boxes in this standing pose (+5..+16 band), and the 6 u grid is too coarse to decide chest/stomach or head/arm boundaries. Follow-up if needed: 1-2 u step across +0..+25.
- One shot per cell; positions differ by spread. Resolution about 6 u.
- Victim pose is a single pinned standing sequence (vseq 19); crouch and moving poses are not covered.
- Attacker is a glock, not the weapon used in game; hit-group geometry does not depend on the weapon, damage scaling is out of scope here.
- A TRACE-on/off A/B for the clobber audit is not part of this PR.
