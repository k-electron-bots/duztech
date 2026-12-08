# weaponbox-drop: live DropPlayerItem weaponbox cell

Rig build (cs.so md5): **8d4c461eb157adbb7efec86fad23b69d** (= 81f85cbc + the V2 DUZ_DROP instrumentation block in DuzDuelExec, bot.cpp; print-only, env-gated on DUZ_DROP; the legacy DUZ_IN-gated drop block is unreachable under the V2 two-stream path).

## Setup
- ent1 drops its active usp at grid t=201.0000 (row 100 of an msec 10 stream; DUZ_DROP=0, dx=0: ent2 not moved). `dw.in.csv` = 400-row idle stream, both clients. Standard duel positions/yaws, hp 100/100, armor 0.
- Run script = `run-duel.sh` plus `mp_item_staytime 8` on the console before map start.
- Rig cvar ammodrop (`mp_ammodrop`) = **1** (its compiled default; nothing in the cell sets it). The box-contents rule flips at ammodrop >= 2 (bPackAmmo, player.cpp:8545-8552).
- bot_add creation, AI skipped under DUZ_DUEL, no bot AI.

## MEASURED
- Spawn geometry (player.cpp:8538-8540): box org = player org + forward*10 (measured (+10, 0, 0) at yaw 0); box vel = forward*300 + forward*100 = (400, 0, 0). ReGameDLL adds no player-velocity term.
- Weaponbox entity: CWeaponBox::Spawn does UTIL_SetSize(pev, g_vecZero, g_vecZero): zero-extent point entity, SOLID_TRIGGER + MOVETYPE_TOSS. Measured linked absbox = org +/-16 in x/y, +0/+16 in z (engine trigger absbox expansion). The source drop/pickup path has no player-hull trace: drop is the position math above; pickup is trigger Touch against the weaponbox's own absbox. (Settles the [U] behind the sim's drop/pickup hull picks.)
- Ammo: live drop at ammodrop 1 packs NO ammo; the dropper keeps all 45acp (m_rgAmmo unchanged post-drop). The box carries the weapon with its clip.
- Inventory: p1 items after the drop = knife only (id 29); p2 unchanged (16 29).
- Lifetime: CreateWeaponBox sets nextthink = gpGlobals->time + mp_item_staytime (player.cpp:1391-1392), latched on REAL engine time (the DUZDROP spawn line shows gp/engT/nextthink). Measured expiry exactly 8.00 engine-seconds after spawn.
- Box comes to rest ~59 frames after the drop: fl=512 (FL_ONGROUND), vel 0, org z = floor + 0.03125.

## LIMITATIONS (named)
- 1.84: death drops are unobservable on fake clients. This cell exercises the live-drop path only; the death-drop PackAmmo path is a NAMED GAP, unmeasurable on fake clients; a future real-client capture would close it.
- Repeatability: MOVETYPE_TOSS integrates with REAL engine frametime (measured jitter 0.0098-0.011 s/frame even with host_framerate 0.01; a DUZ_DROP-scoped frametime pin had no effect and was reverted). Per-frame box org/vel after n=0 and the expiry frame count are NOT byte-reproducible (box gone at n=785 in r1, n=782 in r2). Byte-identical n=2: both player out csvs (excluding the time column), the drop-event grid time, the n=0 row (formula-exact spawn org/vel), the bbox mins/maxs/absbox fields, and every inventory/ammo/items field on every DUZDROP line.
- m_bHasPrimary in the DUZDROP lines is HUD state, not authoritative inventory: it reads 0 for p2 while p2 holds a usp.

## Files
- `dw.in.csv`: input stream (both clients).
- `dw-r{1,2}.out{1,2}.csv`: per-client output, 36 columns (DUZ_OUTPZ unset).
- `dw-r{1,2}.srv.log.txt`: full server logs; DUZDROP lines carry grid t (per-frame) and, on the spawn line, engine wall times (gp/engT/nextthink) that vary run to run.
