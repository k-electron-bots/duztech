# Duel rig: scripted two-client captures on the ReGameDLL oracle

Status: rig harness + P1 glock18 capture. Fixtures only; no ledger rows (parity writes those). Labels: MEASURED = read from the rig output in this dir. INFERRED = reasoning, not tested.

## What this is

Two fake clients (ent 1, ent 2) on aim_duztec run scripted usercmds from CSV, one command per server frame, with no bot AI. The rig is our ReGameDLL source build on retail HLDS. All rig changes are env-gated (DUZ_DUEL=1); with the env unset behavior is stock. Source change: `rig-duel.patch.txt` (diff against ReGameDLL_CS commit 1f16a7f25c14, includes older DUZ_IN replay changes). Driver: `run-duel.sh.txt`.

Rig build md5 (cs.so): **9fae18bda269e26fa6a452a47549c26c** (p1-glock era). Captures span multiple rig builds (b73b28b7 / b2d249de / eda30cec lineage, later 63c0203b / 81f85cbc / 8d4c461e); each fixture dir's README records the build its captures ran on. Manifest of every capture: `manifest.json`.

## Rig-source changes (documented per the main ruling)

- DUZ_DUEL: scripted command executor (`DuzDuelExec` in game_shared/bot/bot.cpp). Bot Upkeep/Update (AI) are skipped, BotThink runs every server frame. Bot quota is off.
- DUZ_SEED: per-command seed override applied in client.cpp CmdStart. MEASURED earlier: the engine passes random_seed = 0 on every fake-client command (4497 calls), so seed 0 is the engine value.
- DUZFB log line in cbase.cpp FireBullets3 (logging only).
- Pinned grid clock (DUZ_NOGRID=1 disables): after DUZSTART each client has its own clock that starts at 200.0000 and advances exactly the command msec per row. gpGlobals->time is set from it in the hook and in PlayerPreThink/PostThink. Reason: HLDS ignores host_framerate here, engine frametime is real-time (MEASURED 0.0100-0.0108 s per frame).
- Setup (give/pos/yaw/hp/armor) now runs DUZ_SETTLE (default 700) frames after both players are alive, then 30 more frames, then DUZSTART. Reason: the engine restarts the round about 3 s after Game_Commencing and respawns both players (position reset, clip refilled, maxspeed 1.0 for one row). MEASURED: in earlier captures this landed at row 235 or 236 depending on the run and was the only source of run-to-run difference. The rig now starts after it.

## Input CSV (no header), one row per command

`fwd,side,up,btn,pitch,yaw,msec,sel,seed`. btn bits: IN_ATTACK 1, IN_JUMP 2, IN_DUCK 4, IN_ATTACK2 2048. pitch/yaw absolute view angle. sel 0 none, 1 knife, 10+n = nth weapon of the DUZ_GIVE list (0-based). seed >= 0 overrides, -1 keeps engine value.
Start state env per client n: DUZ_GIVE<n>, DUZ_POS<n>=x,y,z, DUZ_YAW<n>, DUZ_HP<n>, DUZ_ARMOR<n>, DUZ_HELMET<n>. Knife always kept, 3 of every ammo type given. mp_buytime 0, mp_freezetime 0.

## Output CSV (header, 36 columns; 37 when the rig runs with DUZ_OUTPZ=1, which appends punchz = pev->punchangle.z). Older fixtures lack col 37; replay treats it as optional.

row, ent, time, ox, oy, oz, vx, vy, vz, pitch, yaw, health, armor, dead, flags, msec, acc, shots, clip, punchx, punchy, wid, nextprimary, nextsecondary, btn, canshoot, nextattack, ammo, seed, wstate, fov, maxspeed, fwd, side, up, cmdbtn.

- Row k = command k (0-based, after DUZSTART). Written AFTER the command ran. time = pinned grid clock, 200 + sum of msec up to and including row k, equal on both clients.
- pitch/yaw = v_angle (absolute view angle from the command, no punch). punchx/punchy = pev->punchangle, separate. Shot direction uses v_angle + punch.
- nextprimary/nextsecondary/nextattack are weapon-relative values as the engine stores them (they count down by msec). Compare relative to the first fire row.
- flags = raw pev->flags: FL_INWATER 16, FL_ONGROUND 512, FL_FAKECLIENT 8192 (always set), FL_DUCKING 16384. Mask before compare (standing grounded = 8712 here).
- ammo = reserve ammo of the active weapon's primary ammo type. wid weapon id (glock18 17, usp 16).

## Event log (`seedN.events.txt`, grep of server log; DUZSETUP/DUZSTART lines dropped because they carry engine time)

- `DUZFB t ent seed spread x y aim right up dir src dmg pen`: one per bullet, the shot event. x,y are the two spread draws, dir = aim + x*spread*right + y*spread*up.
- `DUZDMG t victim attacker dmg(before armor) type hitgroup hp armor dist`: hp and armor are BEFORE this damage.
- `DUZKILL t victim attacker hitgroup hp`. Later builds add `DUZKICK` (head-kick trace: k, t, victim, draw, dmg, pz, cellseed), `DUZHITF`, and `DUZDROP` (weaponbox trace) lines; see the punchz, punch-decay-2client and weaponbox-drop cell READMEs. There is no DUZSHOT line.
- t is the pinned grid clock of the acting client.

## Repeatability (MEASURED, glock P1 seed 0, 475 rows x 2 clients)

- Final build, 3 runs: all three byte-identical in both CSVs (including the jump segment).
- Earlier builds (same script): real-time frame clock gave time deltas 0.0100-0.0108 s and row-level differences (up to 25 rows from the round-restart row onward: oz, vz, flags, canshoot, maxspeed, clip, ammo, nextprimary, nextattack). Pinning the clock alone left 1 of 3 runs different; moving the start after the round restart removed it. This history is why the repeat count in this dir is small: n = 3 identical runs on the final build, seed 0 only. Seeds 1 and 12345 were captured once each (n = 1); their repeatability is not measured.
- Event-log t for DUZFB/DUZDMG is on the same grid and repeats with the CSV (checked for seed 0 shape only, not byte-diffed across the 3 runs).

## Captures

- `p1-glock/`: see its README.
