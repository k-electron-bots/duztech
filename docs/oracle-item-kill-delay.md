# Oracle item kill delay (dropped weapon box), aim_duztec

Rig: ReGameDLL source build, 1 replay bot (ent1, T; DUZ_GIVE=weapon_m4a1 was set, but the spawn inventory line DUZINV shows active wid=17 (USP, clip 20) and knife; which item the box held was not logged) and 1 stopped CT bot (ent2, placed 500 u away so it cannot pick up). ent1 drops its active weapon (DropPlayerItem) at t=40.0086 s, after the join-induced first round end and restart, so no round restart removes the box.

Measured (fixture `fixtures/oracle/item-kill-delay/trace.txt`):
- Box first seen t=40.0086, `nextthink`=340.0086, remaining 300.0000 s, cvar mp_item_staytime=300.0.
- Box gone first seen at t=340.0155 (next frame after nextthink). Alive 300.0070 s, i.e. 300 s plus one 10 ms frame boundary.
- Source: CGameRules::GetItemKillDelay returns item_staytime.value (gamerules.h:964-970, game.cpp:133); used for the box lifetime at player.cpp:1472.

Earlier runs that dropped at t=18.6 saw the box vanish 3.02 s later; that is the join-induced round restart (docs/oracle-round-timing), not the kill delay.

Rig only: DUZ_KILLDELAY hook and DUZ_DROPT in game_shared/bot/bot.cpp.

Not measured (source-read [R] only): defuser and shield kill delays, player.cpp:3506 and 10647, both GetItemKillDelay().
