# Armoury pickup, oracle measurement

Source: ReGameDLL weapons.cpp ArmouryTouch (~2656-2760): primaries return early if `m_bHasPrimary`; else count--, GiveNamedItemEx, GiveAmmo(table amount, ammo type, max). M4A1 row: "556Nato", 60, max 90.

Rig: armoury_entity (item=6 = M4A1, count=1) spawned on the replay bot via DUZ_ARMOURY (rig-only hook, runarm.sh), per-tick inventory log. Fixtures: packages/sim/test/fixtures/oracle/armoury-pickup/{arm-fresh,arm-held}.trace.txt.

| case | before | after next tick |
|---|---|---|
| fresh (knife+usp, 556Nato 0) | hasprimary 0, active usp (17) | m4a1 (wid 22) in slot 1, clip 30, active switched to m4a1, 556Nato = 60 |
| held ak47 (given with full ammo, 556Nato 90) | hasprimary 1 | no change for 80 ticks: still ak47 only, ammo identical, no pickup |

Notes: the armoury's own remaining count after touch was not logged. Held-class case measured with ak47 only; touch is blocked by m_bHasPrimary for any primary, per source.

## Judge notes

1. Ammo ids: slot 4 = 556Nato. This is inferred from the source table (M4A1 gives "556Nato" 60) and the 0 to 60 jump on the fresh case. The rig did not print ammo names.
2. The held case had both ammo types at max (slot 1 = 30, slot 4 = 90), so "ammo unchanged" is weak on its own. The block is proven by the weapon list staying ak47-only (slot 1 wid 28) for all 80 ticks.
3. The bot-only gate in ArmouryTouch (`pToucher->IsBot() && !IsWeaponUseable(item)`, weapons.cpp ~2705) did not block this bot; the fresh case picked up normally.
