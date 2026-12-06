# Armoury pickup, oracle measurement

Source: ReGameDLL weapons.cpp ArmouryTouch (~2656-2760): primaries return early if `m_bHasPrimary`; else count--, GiveNamedItemEx, GiveAmmo(table amount, ammo type, max). M4A1 row: "556Nato", 60, max 90.

Rig: armoury_entity (item=6 = M4A1, count=1) spawned on the replay bot via DUZ_ARMOURY (rig-only hook, runarm.sh), per-tick inventory log. Fixtures: packages/sim/test/fixtures/oracle/armoury-pickup/{arm-fresh,arm-held}.trace.txt.

| case | before | after next tick |
|---|---|---|
| fresh (knife+usp, 556Nato 0) | hasprimary 0, active usp (17) | m4a1 (wid 22) in slot 1, clip 30, active switched to m4a1, 556Nato = 60 |
| held ak47 (given with full ammo, 556Nato 90) | hasprimary 1 | no change for 80 ticks: still ak47 only, ammo identical, no pickup |

Notes: the armoury's own remaining count after touch was not logged. Held-class case measured with ak47 only; touch is blocked by m_bHasPrimary for any primary, per source.
