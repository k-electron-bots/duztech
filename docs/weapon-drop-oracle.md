# Dropped weapon pickup, oracle measurement

Rig: ent1 (T, holds ak47 via DUZ_GIVE, zero input) calls DropPlayerItem("") on its active weapon at t=19.0338 (rig-only hook DUZ_DROP, rundrop.sh); ent2 (CT, knife+usp, no primary, bot_stop) is pinned 120 u ahead (+x) of ent1 every tick so the drop lands on it. Fixture: packages/sim/test/fixtures/oracle/weapon-drop/drop-near.trace.txt (+ rundrop.sh), 151 rows at 100 Hz.

Source: player.cpp:8432-8575 DropPlayerItem (box at origin + v_forward*10, velocity v_forward*300 + v_forward*100 = 400 along facing; lifetime CGameRules::GetItemKillDelay()), CreateWeaponBox player.cpp:1380-1400; weapons.cpp:2012 CWeaponBox::Touch (returns unless pev->flags & FL_ONGROUND, only live players, not VIP / drawn shield).

Measured:
- Row 1 (t=19.0338): box at x=-1142 (ent1 x -1152, +10), vel (400,0,0), fl=0; ent1 loses the ak47 (items: knife only, hasprimary 0).
- The box falls and slides: z -30.4 at row 8, -51.0 at row 24 (vz -187.9), still airborne at row 29 (z -61.6, vz -228.1), always fl=0.
- Row 30 (t=19.3292): lands at origin (-1024.0,-896.0,-64.0), velocity 0, fl=512 (FL_ONGROUND). Ground contact stops it immediately (no slide).
- Row 31 (t=19.3402), the next frame: box gone, ent2 holds weapon 28 (ak47) plus 16/29, hasprimary 1.
- The box overlapped ent2's hull in the air from row 28 (x -1032 = ent2 x) to 29 but was NOT picked up while fl=0; pickup happened the first frame after FL_ONGROUND was set. This matches the FL_ONGROUND early return in Touch.

Not measured: held-primary receiver case (the box stays), ammo grant on pickup (not logged), the dropper re-touching its own drop, the item kill delay lifetime, and a drop on the ground without a slide (dropper standing, short drop distance). Only ak47 / no-primary receiver.
