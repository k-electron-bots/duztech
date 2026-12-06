# FindNearbyRetreatSpot by caller (aim_duztec, 12 bots)

Same rig as docs/oracle-nav-hiding-spots.md, with a caller tag set before each call (rig hook, g_duzCaller). 4 runs of 125 s after join, 2 per port. File: `fixtures/oracle/nav-hiding-spots/retreat-checks-by-caller.txt` (run id, caller, time, bot, position, area, range, candidates, choice).

Callers: `retreat` = TryToRetreat, cs_bot_statemachine.cpp:260 (range 1000); `reload` = reload-hide, cs_bot_weapon.cpp:743 (range 1000); `ambush` = attack ambush hide, states/cs_bot_attack.cpp:404 (range 200).

Measured counts (calls, none, found, found rate) are in the table below.

| caller | calls | found | found rate |
|---|---|---|---|
| ambush | 50 | 15 | 30% |
| retreat | 92 | 89 | 97% |
| reload | 16 | 16 | 100% |
