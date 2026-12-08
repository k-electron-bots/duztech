# Temperature streams: seeded variation for sim-vs-reference duels (spec, v1 draft)

Status: spec only, no code, no captures. Direction (owner, Dec 7 9:07 PM): add "temperature" to the sims as long as it is consistent between the reference side and duztech, so one seed and temperature give a new match that is played on the reference side and replayed on duztech until parity. Labels: [R] source or measured fact already in the repo, [D] design choice for the judge to rule on, [U] unknown.

## 1. What a stream is
A stream is the existing duel input CSV, one row per command, no header: `fwd,side,up,btn,pitch,yaw,msec,sel,seed` (oracle/duel README: btn bits IN_ATTACK 1, IN_JUMP 2, IN_DUCK 4, IN_ATTACK2 2048; pitch and yaw absolute view angles; sel 0 none, 1 knife, 10+n nth give-list weapon; seed >= 0 overrides the per-command random seed). [R] Both sides already consume this format with exact replay, so v1 needs NO change to either engine harness. One file per client. Setup (give, pos, yaw, hp, armor) stays in the cell's env as today.

A (scenario, seed, temperature) triple names one match: `temp/<scenario>-s<seed>-t<T>` with `.in1.csv`, `.in2.csv` and a manifest row holding the generator version, the three inputs and the sha256 of each file.

## 2. Consistency by construction
- The generator runs ONCE, in one language, and writes the files. Neither engine runs a generator and neither draws from the stream's random numbers. So there is no cross-language random-number risk and no float formatting drift: angles are written with `%.5f`, as the current scripts do.
- The files are the only coupling. Each side replays the same bytes. Consistency check = equal sha256 of the files on both sides before a match is diffed. A mismatch is a harness error, not a divergence.
- The generator's own RNG is a fixed integer generator (splitmix64 seeded from the hash of scenario, seed and channel name) so a stream is reproducible from its triple on any machine. [D] a separate sub-stream per channel (aim, timing, movement, fire) so changing one channel's parameters does not reshuffle the others.
- Per-command `seed` column: set from the generator (a counter hash), so the engine spread draws are fixed by the file too. [R] the reference engine passes seed 0 otherwise; the sim takes the same column.

## 3. Open-loop versus closed-loop [D, judge to rule]
- Open-loop (recommended for v1): the stream is a function of (scenario, seed, T) only. Nothing in it reads game state. Consistency is trivially exact. Cost: aim does not track the opponent, so contact happens when the scripted paths cross; the scenario fixes start positions and both clients' nominal paths so crossing and line of sight happen by design (a duel arena box on the one map).
- Closed-loop (v2, only if the judge wants tracking): a stream builder reads LOGGED state (the reference side's output CSV from a first pass) and writes a second stream from it; the file is then replayed on both sides as in open-loop. Feedback is scripted from logged state, so consistency still holds by file. Limit: a new divergence changes the state after it, so the logged state is the reference side's, and the replay on the sim is still open-loop against it. [U] whether that suits the owner's loop; needs a ruling.

## 4. Temperature and parameters (open-loop v1) [D]
T in [0, 1]. T = 0 must emit the stream of today's scripted duel byte for byte (regression pin: sha256 of the committed P1 cell input). Every channel scales from T and a fixed maximum:

| channel | what varies | T = 0 | T = 1 maximum |
|---|---|---|---|
| aim jitter | per-command yaw and pitch offset on the base bearing, smoothed (first-order, time constant 50 ms) | 0 deg | sigma 1.5 deg yaw, 1.0 deg pitch; pitch clamped to +-89 |
| reaction timing | delay before the first command of each scripted action | 0 ms | up to 300 ms, in multiples of the command msec |
| fire pattern | burst or single, trigger-press spacing | scripted | burst length 1 to 3, gaps 0 to 400 ms |
| strafe choice | direction and hold length of side moves | none | 3 segments of 100 to 600 ms, direction by draw |
| jump and duck | rare events | none | at most 1 jump and 2 duck holds per 5 s |
| engagement order | which client opens fire and the first action delay | scripted | start offset 0 to 500 ms |
| msec | command length | 10 | 10 in v1 [D]; 40 and 50 ms streams after the flinch time law is settled |

Movement stays inside a declared safe box per scenario (no water, no edges, no falls: drowning, falls and knockback are separate open rows). Weapons are the starting sidearms; no buy phase; one map. Match length is fixed by the scenario (default 20 s = 2000 rows at 10 ms), identical for both clients.

## 5. Matches and the diff loop
Each (scenario, seed, T) is a new match. The reference side plays it once (output CSV and event log, committed or hashed). The sim replays the file and the existing differential tool prints the first divergence per entity. Ledger as before: one row per distinct first divergence, written by parity from the tool text line, with a failing-first test before any fix. Same-seed repeat on the reference side must be byte-identical first (measured for the glock P1 cell; each new scenario repeats once before it counts). A condition mismatch (pinned start state not equal) is not a divergence.

## 6. Bars proposed for the judge [D]
1. Stream hash equal on both sides before any diff.
2. T = 0 regression: the generator reproduces the committed P1 stream (sha256) and its existing NO_DIVERGENCE result is unchanged.
3. Determinism: regenerating a triple twice gives equal sha256.
4. Reference repeatability: a match repeated on the reference side is byte-identical (CSV and events with real-time fields dropped).
5. Coverage is reported honestly per match: rows, shots, hits, groups seen, and which channels were non-zero, so a clean diff on a quiet match is not read as broad parity.
6. A divergence is attributed to a source line before any fix; no fitted offset.

## 7. Work split
- Sims lane: the generator (TS or Python, one choice), the scenario table, the manifest and hashes, the T = 0 and determinism tests, and the diff-loop wiring. Light runs only; one match at a time.
- Reference side: run a stream file as an input (no change), repeat once, commit the output.
- Judge: rule on section 3 (open versus closed loop), the bars in section 6 and the parameter ranges in section 4.

## 8. Open questions
1. Open-loop only for v1, or is tracking aim required? (section 3)
2. Maximum jitter and timing ranges: a human-like range, or wide enough to stress the aim path? (section 4)
3. 10 ms only for v1? The flinch time law at other command lengths is still INFERRED.
4. Safe box per scenario: chosen from the map's walkable region, which needs the reference side to confirm no water or edge inside it.
