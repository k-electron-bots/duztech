# Oracle jam and stand rates (12 bots, aim_duztec)

Matches packages/sim/test/bot-body-jam.test.ts: one sample per living bot every 2.0 s of game time; a window counts when the bot moved <4 u (2D) since its previous sample. Jam: cmd.forward > 0 and a living player within 40 u (2D) with |dz| < 72. Stand: the first such nearby player in entity order is a teammate (the test's loop breaks at the first nearby player). Rate = events / (bot-seconds / 2), i.e. per 2 s window.

Rig: ReGameDLL source build, 6T+6CT stock bots (Duz1-12, Default profile), 12 runs, window t=30..150 s, real time. Rig hook DUZ_JAM prints DUZJ lines (time, id, team, x, y, z, bot forwardSpeed, IsAttacking, IsEnemyVisible, state name, near flags). Raw samples: `fixtures/oracle/jam-stand/samples-*.txt`; analysis `jamstand.py.txt`; all events `events.json`; output `summary.txt`.

Engaged flag: the sim guard has no engaged flag; two rig equivalents are given: A = the bot's own IsAttacking() (m_isAttacking), and E = IsAttacking() or IsEnemyVisible() (m_isEnemyVisible result). The bots-lane figures should be compared with whichever matches the sim's wasEngaging; I did not check that mapping.

## Results (n = 11868 bot-seconds, 5934 windows, 12 runs)
- Pooled: jam 0.0017, stand 0.0088 per window. Mean of per-run rates: jam 0.0016, stand 0.0086. Max per run: jam 0.0058, stand 0.0232.
- By IsAttacking: jam engaged 0.0025 (5 events / 1967 windows), non-engaged 0.0013 (5 / 3967); stand engaged 0.0178 (35 / 1967), non-engaged 0.0043 (17 / 3967).
- By attacking-or-visible: jam E 0.0023 (6 / 2590), N 0.0012 (4 / 3344); stand E 0.0151 (39 / 2590), N 0.0039 (13 / 3344).
- Event counts are small (10 jam, 52 stand); jam rates carry wide uncertainty.
- Per run (jam, stand): a1 .0041/.0061, a2 0/.0071, b1 0/.0022, b2 0/0, c1 .0045/.0227, c2 0/.0107, c3 0/0, c4 0/.0034, d1 0/.0094, d2 .0058/.0232, d3 .0053/.0159, d4 0/.0025.
- State at event (state name / engaged flag): jam: Hunt non-engaged 4, MoveTo attacking 3, Hide enemy-visible 1, Buy attacking 1, Idle attacking 1. Stand: Idle attacking 10, InvestigateNoise attacking 9, Hunt non-engaged 7, Hunt attacking 6, MoveTo attacking 5, Hide enemy-visible 4, Hide non-engaged 4, Hide attacking 3, Buy attacking 2, others 2.
- The "state" is the state-machine state; when m_isAttacking is set the Attack state overrides it, so "Idle/attacking" means Attack was active over an Idle underlying state.

Prior bots-lane figure (2 s decimated, own flags): standE .0017, standN .0044. Measured here standN (IsAttacking) 0.0043 matches; standE is 0.0178 (IsAttacking) or 0.0151, about 9x higher. That difference is measured; its cause is not investigated.

Caveats: small counts (10 jam, 52 stand events); 3 of the 62 events are in the Buy state; the 9x gap to the old standE .0017 is a framing difference (flag and decimation), not investigated.
