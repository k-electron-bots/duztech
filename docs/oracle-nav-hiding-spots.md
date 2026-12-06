# Oracle nav areas and hiding spots, aim_duztec

Source: ReGameDLL source build on retail HLDS, map `aim_duztec`, nav file `maps/aim_duztec.nav` (41755 bytes, md5 `5d6f3432565b025fc53b5d118be31708`, committed as `aim_duztec.nav` in the fixture dir). The rig loads this file; the dump is the in-memory state (TheNavAreaList, TheHidingSpotList) after load, not a re-parse.

Counts (measured): 131 nav areas, 59 hiding spots. 95 areas have 0 spots, 18 have 1, 15 have 2, 2 have 4, 1 has 3.
Spot flags (nav_area.h:HidingSpot): 1 IN_COVER, 2 GOOD_SNIPER_SPOT, 4 IDEAL_SNIPER_SPOT. Bit sets seen: 4:31, 5:9, 2:6, 1:5, 0:4, 3:4.

Files (`packages/sim/test/fixtures/oracle/nav-hiding-spots/`):
- `nav-hiding-spots.json`: per area id, place, attributes, extent lo/hi, center, spot count; per spot id, area id, position, flags.
- `hiding-spots.csv`: spot_id,area_id,x,y,z,flags.
- `retreat-checks.txt`: 93 FindNearbyRetreatSpot calls from 2 runs of the 12-bot rig (n1, n2): time, bot, bot position, last known area id, maxRange, candidate count, candidate positions (after the occupied, visible-to-enemy-team and closest-to-enemy filters in CollectRetreatSpotsFunctor, cs_bot.h:1485), and the chosen index and position or `none`. 37 of 93 returned none. The choice is `RANDOM_LONG` over the candidates (cs_bot.cpp:875-890), so only the candidate set is checkable, not the pick.

Rig hooks (rig only): DUZ_NAVDUMP dump in bot.cpp, DUZRSPOT print in FindNearbyRetreatSpot. Spots are in area order; the search is breadth-first from the bot's last known area out to maxRange (200 from cs_bot_attack.cpp:404, 1000 from cs_bot_weapon.cpp:743, cs_bot_statemachine.cpp:260 maxRange).

## Correction: caller attribution by maxRange (source-read)
- maxRange 200: only `states/cs_bot_attack.cpp:404` (33.3% ambush hide while attacking). It is not the reload-hide caller.
- maxRange 1000: two callers, `cs_bot_weapon.cpp:743` (reload-hide, "Retreating to a safe spot to reload") and `cs_bot_statemachine.cpp:260` (TryToRetreat). The log does not record the caller, so the 67 range-1000 calls (51 found, 76%) mix both and cannot be split from `retreat-checks.txt`.
