# Retail DLL + Metamod-r + AMX Mod X notes (probe for ledger 1.102)

Goal: measure natural-elimination round dwell on the unmodified retail game DLL (app 90 cs.so). Result so far: fake clients work, elimination did not fire. No binaries are committed here. All tooling is public releases; the retail binary is not patched or instrumented.

## What works
- Stock retail cs.so adds no bots with bot_add_* on a headless run (bot_enable defaults off, no hook), so fake clients need a plugin.
- Metamod-r 1.3.0.149 (github.com/theAsmodai/metamod-r releases) and AMX Mod X 1.10.0.5467 (amxmodx.org base + cstrike packages) load on retail.
- Gotchas:
  - The retail engine only loads a gamedll from cstrike/dlls/. Copy metamod_i386.so to cstrike/dlls/metamod.so and set `gamedll_linux "dlls/metamod.so"` in liblist.gam (a path under addons/ makes the engine fail with "Couldn't get GiveFnptrsToDll").
  - Metamod-r reads cstrike/plugins.ini (line: `linux addons/amxmodx/dlls/amxmodx_mm_i386.so`), not addons/metamod/plugins.ini.
  - cstrike/addons/amxmodx/configs/plugins.ini lists the plugin, modules.ini lists fakemeta, hamsandwich, cstrike.
  - amxxpc is a 32-bit binary: run it through the 32-bit loader, and check "Done." in its output. A failed compile leaves the old .amxx in place and the run silently uses it.
  - plugin needs `#pragma semicolon 0` or semicolons before `}`.
- Plugin shape: `engfunc(EngFunc_CreateFakeClient, name)`, `FreeEntPrivateData`, `dllfunc(DLLFunc_ClientConnect ...)`, `ClientPutInServer`, set FL_FAKECLIENT, `cs_set_user_team`, then `ExecuteHamB(Ham_CS_RoundRespawn, id)`. `status` then shows both bots alive.

## What did not work (as of 2026-12-05)
- Killing the CT (user_kill, DLLFunc_ClientKill, Ham_Killed, Ham_TakeDamage 500): no death, no Round_End logged, the calling script stops responding.
- Round timer expiry (mp_roundtime 1, both alive, ~100 s game time): no Round_End.
- Shooter (T fake client, EngFunc_RunPlayerMove with IN_ATTACK aimed at a CT placed 60u away, ~65 s): CT hp stayed 100.
- Not tried: real network-client join handshake instead of CreateFakeClient.

Fallback ruled by the judge: dwell = ReGameDLL 5 s, retail unmeasured.
