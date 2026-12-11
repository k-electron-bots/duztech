# Round-flow oracle fixtures (ReGameDLL source build on retail HLDS, aim_duztec)

Scenario: T replay bot kills a stationary CT with 3 spaced AK taps, round ends (T win), round restarts, both respawn.

| fixture                        | flavor                                                            | CT death row    | respawn row     | death-to-respawn   | T survivor after respawn              |
| ------------------------------ | ----------------------------------------------------------------- | --------------- | --------------- | ------------------ | ------------------------------------- |
| roundflow-natural.{in,out}.csv | PRIMARY: natural elimination, no sv_restartround (commit 02b0045) | 1280 (t=35.456) | 1767 (t=40.473) | 5.017 s (487 rows) | keeps AK (wid 28, clip 23, reserve 0) |
| roundflow.{in,out}.csv         | CONTROL: sv_restartround before the capture (commit 09076e5)      | 280             | 570             | 3.017 s (290 rows) | stripped to default glock 20/40       |

Numbers were read from the raw out CSVs (ent 1 rows).

Basis (checked 12-07 against the committed fixtures, commit 02b0045): both ents (1 = T, 2 = CT) are replay-driven in the in/out CSVs (2200 input rows each; the CT's rows are idle input), 2 bots total, no natural bot AI ran in this capture. The round end and respawn timing come from the game rules (cvars, mp_round_restart_delay default 5), not from bot cadence, so the old-rig command-interval artifact (0.0) does not apply and the VERIFIED label stands for these rows. NOT recorded in the repo: the cs.so md5 of the Dec 4 build and the exact DUZ_IN invocation of the original run (only the rebuilt-rig recipe is committed), so those two items are unverified.

## CT z states (both recorded verbatim)

- Original capture (committed CSVs): CT centre z 1.0 (floating 29u above the -64 floor). Cause: bot_stop landed before the CT's first RunPlayerMove, so it never gained ONGROUND.
- Rebuilt rig: CT centre z -27.97 (standing, grounded).
  The sim harness pins the CT to the oracle row's pos/vel for the original capture. A rebuilt-rig diff must expect the z difference; it is a setup artifact, not a gamerules difference.

## Caveats

- The natural capture did NOT reproduce on the rebuilt rig (rig-recipe/). On the rebuilt rig the T spawns elsewhere and never lands the 3 taps; the CT stands grounded (z -27.97) instead of floating at z 1.0 as in the original capture (bot_stop landed before its first PlayerMove). This is a spawn/stop timing gap in the harness setup, not a gamerules difference. The committed CSVs are the recorded evidence and are self-consistent. The 5.017 s capture stands as the measurement; the replay gap is a harness-setup caveat, not a challenge to the value.
- On the rebuilt rig, the second bot joining at match start causes Round_End then Round_Start exactly 3 s later (a join-induced game-commencing draw). That is a restart-flavored 3.0 s path, not an elimination. It supports reading older "3.0 s" dwell captures as restart-flavored.
- No retail-DLL (app 90 cs.so) elimination dwell has been measured yet.
- ROUND_END_DWELL is out of scope for this PR. No sim changes.

## Test

test/roundflow-oracle.test.ts runs both fixtures. Both are known-red (it.fails): the sim does not match, and the harness setup still mirrors the restart capture (e.g. T.ammo reserve 90 vs oracle 0 at frame 0 for natural).
