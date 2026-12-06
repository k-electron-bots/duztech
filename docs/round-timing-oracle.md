# Round end / restart timing, oracle measurement

Rig: ReGameDLL (FIXES+ADD+API), aim_duztec, 2 bots (ent1 T "Duz1", ent2 CT "Duz2"), freezetime 0, default cvars. Hooks: DUZ_RND (round-state transitions from ent 1's think, game time), DUZ_KILLA=22,26.5 (Kill() ent2 at t>22, Kill() ent1 at t>26.5). Fixture: packages/sim/test/fixtures/oracle/round-timing/round-timing.trace.txt (+ run-obs.sh). Source: multiplay_gamerules.cpp CheckWinConditions / OnRoundEnd_Intercept(..., GetRoundRestartDelay()).

Measured (game time):

| event | t | note |
|---|---|---|
| join-induced Game_Commencing round end (win=3 draw) | 18.8008 | restartT = 21.801, i.e. +3.000 |
| Round_Start (respawn, freeze period flag 1 then 0) | 21.8075 / 21.8176 | restartT reached; freezetime 0 so freeze clears 0.01 s later |
| last CT dies (ent2, Kill()) | 22.0039 | same tick: term=1, win=2 (Terrorists_Win), restartT = 27.0039 = +5.000 (round restart delay) |
| ent1 killed while terminating | 26.5084 | no effect on timing |
| next Round_Start / respawn | 27.0097 | 5.006 after the kill; both bots alive, health 100, at new spawn points |

- Win condition: eliminating the whole enemy team ends the round on the same tick as the last kill (no delay); winner Terrorists. Round_End to Round_Start is 5.000 s plus up to one frame.
- Respawn: health 100, deadflag 0, new origin. Spawn points differ between rounds: ent1 (-1088,-832,-3) then (-1024,-896,-3); ent2 (-2368,-416,1) then (-2304,-448,1). Origins are spawn z; they settle to z=-28 (floor) within the next second.
- Economy (acct, bots buy during the round start; see ent1 800 -> 90 before round end): at the 27.0097 restart ent1 (T, winner) acct 90 -> 3090 (+3000 round-win bonus), ent2 (CT, loser) 800 -> 2200 (+1400 loss bonus, first loss). The kills here were Kill() suicides, so no kill reward is in these numbers.
- The 3 s Game_Commencing delay before the first round and the 5 s delay after a decided round are both seen in restartT.

Caveats: the win-bonus and loss-bonus values (3000 / 1400) are read from the acct delta, not from the source cvars (not yet cited); timelimit draw (Round_Draw) was not measured (the run ended first); one seed, spawn selection order not characterized.

Source cites for the bonuses: gamerules.h:130-131 REWARD_CTS_WIN / REWARD_TERRORISTS_WIN = 3000; gamerules.h:140 REWARD_LOSER_BONUS_DEFAULT = 1400; gamerules.h:143 REWARD_LOSER_BONUS_ADD = 500; multiplay_gamerules.cpp:1368 RR_TERRORISTS_WIN on no-bomb-target maps. These match the measured +3000 / +1400 deltas.
