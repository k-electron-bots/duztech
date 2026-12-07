# DUZ_TRACE UTIL_MakeVectors clobber audit (rig hunk 44)

Judge question (Dec 7): the rig's DUZ_TRACE block in CBot::ExecuteCommand calls `UTIL_MakeVectors(pev->v_angle)`, which overwrites `gpGlobals->v_forward/v_right/v_up`, and resets `gpGlobals->trace_flags` to 0. Does any committed replay fixture captured with TRACE on have a reader of those globals after the call in the same frame? Labels: [R] source-read (ReGameDLL base 1f16a7f, rig source /tmp/rgd, same line numbers as `rig-recipe/regamedll-rig.patch`), VERIFIED = checked in the committed scripts.

## Where the clobber sits
`game_shared/bot/bot.cpp` ExecuteCommand: `PLAYER_RUN_MOVE(...)` (line ~415) runs the whole player command in the engine, including PreThink, pmove, PostThink and ItemPostFrame, so the weapon fire for that command (PrimaryAttack/SecondaryAttack, FireBullets3, knife Swing/Stab) has already happened. The TRACE block runs after it, only when `duzReplay && DUZ_TRACE && (buttons & (IN_ATTACK|IN_ATTACK2))`. So it clobbers the basis only after the shot it logs.

## Captures with TRACE on (VERIFIED from the committed drivers)
`DUZ_TRACE=1` is set in: `plateau-lip/runlip.sh`, `plateau-lip/runvoid.sh`, `usp-silencer/runsil.sh`, `live-pose-onehanded/runb.sh`, `runbg.sh`, `runw.sh`, `live-pose-classes/runbc.sh`, `water-climbout/runwater.sh`, `rig-recipe/drivers/melee-drive4.sh`, `rig-recipe/drivers/awp-drive2.sh`; and the glock set (`glock-core.md`: `DUZ_TRACE=1`, glock-acc/ladder/reload fixtures) and the USP hit-group/ladder set (`usp-hitgroup-falloff.md`, "DUZ_TRACE hitgroup print") per their docs. Only frames with an attack button run the block; I did not tabulate which fixtures contain attack frames, since the audit below finds no reader either way.

## Readers of gpGlobals->v_forward/right/up after the call [R]
Every use of the three globals in `dlls/` and `game_shared/` was listed with the nearest preceding `UTIL_MakeVectors` in the same function.
- Weapon fire, FireBullets3 inputs: every `wpn_shared/*.cpp` fire function calls `UTIL_MakeVectors(v_angle + punchangle)` itself before reading (e.g. wpn_usp.cpp:210 then :218; wpn_awp.cpp:159/166; wpn_knife.cpp:278/281, :482/485). `CBaseEntity::FireBullets3` reads `v_right`/`v_up` (cbase.cpp:1284-1285) and FireBullets/FireBuckshots read them at :1030-1031, :1075, :1178-1179, :1221, but they are only called from those weapon functions, after the caller's MakeVectors.
- Bot code: cs_bot_update.cpp:227/231, cs_bot_weapon.cpp:907/910 and :934/937, cs_bot_manager.cpp:1197/1199 each make their own basis first. None reads a stale one.
- Others with their own MakeVectors: combat.cpp:131/133, util.cpp:89/90, subs.cpp, func_break.cpp, ggrenade.cpp.
- Additional readers the judge grepped, each making its own basis first: weapons.cpp :687-695 and :824-853, combat.cpp :131-133, player.cpp :663, :2493-2534, :3081, :3497-3503, ggrenade.cpp :507-509 (judge-supplied cites, not re-read by me).
- Readers WITHOUT a local MakeVectors: player.cpp:6979 (debug client command 107, never issued), hostage_follow.cpp:180 (hostage AI; aim_duztec has no hostage entities), effects.cpp:1470-1482 (gib shooter entity think; none in aim_duztec), lights.cpp:150-156 (CEnvLight::Spawn at map load, calls UTIL_MakeAimVectors itself at :148), client.cpp:725 (ClientPutInServer at connect). aim_duztec.bsp (md5 d7acceed15d31d80285eb400c5ebc435) contains no shooter or hostage classnames (strings check).
- `trace_flags`: every stock setter (cbase.cpp:1063/1209/1369, wpn_knife.cpp:133/154/284/293, combat.cpp:45) sets it immediately before its own trace (stock reset behavior after the trace not individually checked); the rig resets to 0 after its own KNIFE trace. Nothing reads it between commands.
- The next bot command's fire path again starts with its own MakeVectors, so the clobber cannot carry into the next frame's shot. The passive victim (ent 2) path has no MakeVectors reader either.

## Verdict
No reader of the clobbered globals after the call site in the same frame (and none in later frames without a fresh MakeVectors). The TRACE-on replay fixtures stay stock-equivalent. No "affected" ledger flag is needed for this cause. Remaining unverified: engine-side (retail HLDS) reads of `gpGlobals->v_*` after RunPlayerMove cannot be source-read (no decompiling), but the pm code uses its own `pmove` vectors so this is not source-verified for the engine; a direct A/B (TRACE on vs off, same input, compare out.csv) is the empirical check and is queued with the hit-group sweep; any difference flags the TRACE-on fixtures "affected".

## Hit-group sweep
The DUZHIT hook (rig hunk 35, player.cpp TraceAttack) is read-only and needs no TRACE. The sweep driver will run with DUZ_TRACE unset.

## Empirical A/B (TRACE on vs off), Dec 7
Rig f14d86f6, same inputs, only DUZ_TRACE differs. Fixtures: `packages/sim/test/fixtures/oracle/trace-ab/`.
1. Multi-shot, post-restart (hit-group sweep cell 800 u, victim yaw 0, dz +12..+42, glock, DUZ_T0=24): DUZHIT records identical TRACE on vs off for all 4 hits (hitgroup, damage, end point, victim pose, attacker origin). Only `t` and the victim animation frame `vframe` differ (run timing). VERIFIED for 4 hits, 6 shots.
2. Single shot (glock-ladder-128-semi input, shooter (-1152,-768), victim yaw 90 guessed because the committed run did not record it): shooter rows 0-363 identical in every column between TRACE on and off (incl. punch, clip, spread accuracy); victim hp 100 -> 77 at the same row 340 in both. From row 364 the runs diverge because the round-restart console command lands at a different game frame (run.sh schedules it by wall clock and the TRACE printf I/O shifts it). TRACE-on of this input also reproduces the committed `glock-ladder-128-semi.out.csv` shooter rows exactly (420 of 420, columns after the time column). Victim rows differ from the committed file only because I guessed the victim yaw.
Result: no difference attributable to the clobber. Caveat: whole-run bit-equality is not achievable because of the restart timing confound; the shot windows are identical. No fixtures flagged "affected".

Scope of the A/B: it covers the fire-frame vectors only (the ones the shot reads: DUZHIT hit records and shooter state through the shot window), not every later gpGlobals reader. Those are covered by the source audit above (#724).
