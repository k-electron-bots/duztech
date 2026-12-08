# rig/ — differential-rig backup (aim_duztec duel rig)

Backup of the pieces needed to rebuild the measurement rig, minus the
third-party map asset (see below). All captures under
`packages/sim/test/fixtures/oracle/duel/` were produced by this rig.

## What the rig is

Retail Half-Life Dedicated Server (HLDS) running the `cstrike` game dll
replaced by a ReGameDLL **source build** with rig-only instrumentation
(env-gated `DUZ_*` hooks, applied as
`packages/sim/test/fixtures/oracle/duel/rig-duel.patch.txt`).
Streams are fed to two fake clients created with `bot_add` (AI skipped
under `DUZ_DUEL`; no bot AI runs in any eval cell).

## hlds build record [VERIFIED from srv.log banner + md5sum]

- Protocol 48, Exe version 1.1.2.7/Stdio (cstrike)
- Exe build 01:34:04 Oct 8 2024 (10211)
- ReGameDLL 5.30.0.844-dev+m
- `hlds_linux` md5 `86a1107b118d4b7f15a25b9b2bd9022a`
- The retail hlds install is NOT in this repo and must be re-obtained
  from Steam (steamcmd, app 90) at this build.

## cs.so (game dll) record [VERIFIED]

- Built from ReGameDLL source + `rig-duel.patch.txt` (in fixtures dir).
- Installed at `hlds/cstrike/dlls/cs.so`.
- Current installed build md5 `f338f774994dc9724980de59b3ecbf47`
  (2026-12-07; recipe v2 + DUZ_SMDUMP + cell-seed latch + DUZ_HBDUMP/DUZHBM
  + DUZMODELS). Rebuild: apply patch, `make`, copy `regamedll/cs.so`.

## Oracle map: aim_duztec — provenance [VERIFIED]

The oracle map is a **third-party community map**, not an asset of this
repo: GameBanana mod 94361, author Marcus Kultti. Map licensing is
Karim's recorded call in `docs/adr/0003-map.md` (CC BY-NC-ND 4.0).

- Map zip md5 `82d3367a524a86ff01a9c204650784bf` (per ADR-0003)
- `aim_duztec.bsp` md5 `d7acceed15d31d80285eb400c5ebc435`, 592,124 bytes,
  BSP version 30, `mapversion 220`, worldspawn title `de_BoomBoomRoom`
- Runtime wad deps (from a retail CS 1.6 install, not in repo):
  de_aztec.wad, halflife.wad, cstrike.wad, de_storm.wad, ajawad.wad,
  de_piranesi.wad, torntextures.wad
- The .bsp is deliberately NOT committed (third-party asset). The only
  copy lives on the rig box (outside this repo) — known gap: no off-box
  copy.

Re-obtain steps:
1. Download GameBanana mod 94361 (aim_duztec by Marcus Kultti); verify
   zip md5 above.
2. Extract `aim_duztec.bsp`; verify md5/size above.
3. Place at `hlds/cstrike/maps/aim_duztec.bsp`.

## Files

- `run-duel.sh.txt` — launcher: boots one hlds, feeds DUZ_IN1/DUZ_IN2
  streams, writes out csvs + srv log. `DUZ_CELLSEED` is derived from a
  trailing `-s<digits>` in the out-prefix when unset. Canonical copy;
  supersedes the older copy in the fixtures dir.
- `env.sh.txt` — 32-bit library paths for hlds.
- `BotProfile.db.txt` — bot profile file the rig boots with
  (single default profile, `Skin = 0`; profile pick itself is
  deterministic, see cs_bot_manager.cpp:1635).
- `boot-sharing/` — evidence for the cross-boot independence check below.
- `md5sums.txt` — md5 of every file above (excludes itself).

## Boot-sharing check (2026-12-07) [MEASURED]

Question: is there any cross-process state (shared counters, unreset
RNG) between two hlds boots?

Method (a priori): two back-to-back boots, identical env and streams
(m4a1 400 ms burst vs idle usp victim), `DUZ_SMDUMP=20`
(16 cellseeds x ranges 5,6,7,8,10,floats x 20 = 1,920 dump lines each),
compare the dumps byte-for-byte and the in-game DUZKB/DUZKICK draw lines
for common k.

Result: dumps byte-identical (1920/1920 lines, diff empty); all 18
in-game draw lines identical across boots. VERIFIED: DUZSM counters
reset per process; identical streams give identical draws across boots;
no cross-boot state observed. Evidence: `boot-sharing/bs*.smdump.txt`,
`boot-sharing/bs*.draws.txt`.
