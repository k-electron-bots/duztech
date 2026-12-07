# 010 Bot difficulty tiers: combat behaviour parity

Status: draft 12-04. B1 (attack state) in row 1.196 and B2 noise reaction and hiding range in row 1.197, replica ported, independent verification pending; B4 fire delay and safe-time knife in row 1.198; B2 enemy-death awareness in row 1.199; B4 head versus chest aim in row 1.200. Spec slices: B3 checked 12-04 and closed as a ledger note (notice chance is REGAMEDLL_ADD, not stock; row 1.173), no slices open. Ledger rows 1.145, 1.146, 1.173 (and the 1.188 to 1.194 audit chain). Source: ReGameDLL_CS
regamedll/dlls/bot (read 12-04). Labels: [R] source-read; replica ported, independent verification pending, not
played live; nothing VERIFIED (no rig oracle for bot feel).

## What a tier changes

Profile values (skill, aggression, reaction, attack delay) are ported (row 1.173, spec 007). The audit asks where
the SOURCE reads a profile value and whether our code does the same. Result of the first pass:

| Source site | Reads | Ours | Status |
| --- | --- | --- | --- |
| states/cs_bot_attack.cpp:120-136 dodge roll | 80 x skill, x2 knife, 100 when skill > 0.5 and outnumbered | 80 x skill, x2 knife, no outnumbered override | GAP B1 |
| attack.cpp:139 and :188-199 retreat | isCoward = rand > 100 x aggression; retreat if (outnumbered and coward) or (outnumbered by 2+ and aggression < 1) or pinned (7 to 10 s, repeats every 3 to 15 s) | coward = skill < 0.5 (our tuning), pinned retreats once per fight, no 2+ rule | GAP B1 |
| attack.cpp:489-534 dodge block | the whole block (range band and dodge states) runs only if m_dodge, not sniper, not crouch-hold; states STEADY_ON, SLIDE_LEFT, SLIDE_RIGHT (never equal to the previous one), JUMP only first state, skill > 0.5, 33.3%, moving | range band runs even when not dodging, never steady, strict left/right alternation | GAP B1 |
| attack.cpp:52-105 crouch-hold | rolled at attack start, independent of the dodge roll | rolled only if no dodge | GAP B1 |
| cs_bot_init.cpp:161 and attack.cpp:494-497 combat range | m_combatRange = RANDOM_FLOAT(325, 425) once per bot (Initialize); band = range +/- 125 | per-bot range 325-425 from a stateless hash of seed and player id, kept across respawns (#650); the distribution matches, the draws cannot (engine rng) [U]; band +/- 125 [R] | PORTED (#650), distribution [U] |
| states/cs_bot_attack.cpp:491 and :508 range measure | the band and the 2000 u dodge cut-off use toEnemy.Length2D(), the flat origin distance | flat origin distance, as the source [R]; before this the band read the 3D eye-to-sight-point distance, so an enemy on another level read too far and the bot advanced inside the band | PORTED (#654), [R]; line numbers are as read in our ReGameDLL checkout (upstream master reads :492/:509, crouch-far :77/:79) |
| attack.cpp:500 range band | skill < 0.66 or enemy not visible | skill < 0.66 | ported, but see above |
| cs_bot.h:1142 IsNoiseHeard | noise counts after the reaction time | not read at the hearing call site | CHECK B2 |
| cs_bot.h:1468 IsAwareOfEnemyDeath | enemy dead for more than 1 - skill s | not read | CHECK B2 |
| cs_bot_listen.cpp:73 | hiding bot only reacts to noise within 100 + 400 x aggression | not read | CHECK B2 |
| cs_bot_vision.cpp:1269 notice chance | x (0.5 + 0.5 x skill) | not ported, and not a target: IsNoticable and its call site are REGAMEDLL_ADD, not stock; the reference and the replica both notice every FOV-visible enemy | done B3, ledger note 1.173 |
| states/cs_bot_idle.cpp:72 | safe-time knife only if skill > 0.33 | not read | CHECK B4 |
| cs_bot_weapon.cpp:132 and :149 | skill > 0.75 close pistol range; skill < 0.5 spray | not read | CHECK B4 |
| cs_bot_update.cpp:52-63 | aim lead when skill > 0.5 (done 1.191); chest instead of head when skill < 0.8 or AWP etc. | done 1.191 and 1.200 | CHECK B4 |

Out of scope (no data or not in the game): teamwork follow (cs_bot_update.cpp:683-748), radio response, buy
preferences, hostage and bomb rules, hide-to-reload (row 1.192).

## Slices (each: red tests on behaviour, granular commits, reviewer, deploy, clip)

- B1 Attack state parity: dodge roll, coward and outnumbered rules, pinned-down repeat, dodge-state machine, crouch roll
  order, range band inside the dodge block. The current botattack.ts is our own tuning [U] over relayed rows; this
  replaces it with the source rules. Existing tests that pin the tuning are updated in the same PR with the source line
  that justifies each change.
- B2 Hearing and awareness: noise reaction time, enemy-death awareness, hiding bot hearing range.
- B3 Notice chance by skill. CHECKED 12-04, OUT OF SCOPE like 1.192: IsNoticable (cs_bot_vision.cpp:1158) and its only call site (:773-781) are both REGAMEDLL_ADD, so stock notices every enemy that passes the FOV visibility check, which the replica already matches. Closed as a ledger note on row 1.173, no code.
- B4 Weapon choice by skill (safe-time knife, pistol range, spray, head or chest).
Each slice that checks out as already matching closes as a ledger note, not code.

## Demo scenario for the recorder (Playwright, desktop, live build)

1. Open the room with ?max=1&level=0 (team max 1: you join CT, the fill gives T exactly one Easy bot), join CT, go to the open lane.
2. Watch the bot fight you for 30 s. Expected: Easy bot mostly stands and shoots, rarely strafes, no jumps.
3. New room with level=3 (Expert). Expected: strafes left and right in 0.3 to 1 s steps, sometimes pauses, jumps when
   it first engages while moving, retreats when outnumbered (add a second human or bot to your side).
Clip is hosted by the changelog agent and linked here by URL once recorded.

Demo clip: (pending)

### Micro-clips (5 to 15 s each, one change per clip; hosted by the changelog agent, linked here)

- B1 non-dodging bot stands and shoots: room ?max=1&level=0, join CT, stand in the open at about 900u from the
  bot with an AWP-less loadout. Expected for 10 s: the Easy bot shoots from where it stands, no strafe, no closing in
  beyond the 275 to 525u band. Clip: (pending)
- B1 Expert dodge steps: same room with level=3, 10 s in the open at 600u. Expected: strafe left or right every 0.3 to
  1 s, pauses, never the same step twice in a row. Clip: (pending)
- B4 fire cadence: level=0 (Easy) vs level=3 (Expert) bot with a rifle at 600u, 10 s each. Expected: Easy sprays (skill under 0.5), Expert fires spaced shots; a skill above 0.75 pistol bot fires as fast as the trigger allows. Clip: (pending)
- B4 aim spot: an Expert rifle bot and an AWP bot engage the same enemy at 300u, 5 s each. Expected: the rifle bot's tracers ride at the enemy's origin (chest height, no head snapping), the AWP bot's sit a hand lower; an Easy rifle bot sits between the two. Clip: (pending)
- B2 noise reaction: level=3 bot out of sight, fire one shot at 800u behind a wall. Expected: the bot turns and walks to
  the noise only after its reaction time (about 0.2 s at Expert, longer on Easy), not on the shot tick. Clip: (pending)
- B2 hiding range: level=3 AWP bot holding a camp spot; run past at 900u, then at 300u. Expected: it holds for the far
  pass and leaves its spot for the near one (limit 100 + 400 x aggression). Clip: (pending)
- B2b corpse overshoot: room ?max=1&level=3, join CT, let the bot kill a teammate (or die to it first and
  spectate). Expected for 5 to 15 s: after the kill the Expert bot keeps shooting the body for about 1 - skill seconds
  (a beat at Expert, longer on Easy with level=0), then stops; a wall between the bot and the body stops it at once.
  Clip: (pending)
