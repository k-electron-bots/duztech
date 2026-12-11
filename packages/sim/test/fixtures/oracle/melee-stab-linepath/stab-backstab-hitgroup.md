# Knife backstab with a hitgroup multiplier (rig capture 2026-12-06)

Rig as stab-y180-contact.md (extended DUZKNIFE2 trace; victim hp not pinned, read rows 290-361; knife wid 29; victim holds USP wid 16; no weapon state bits). Attacker 24u west of the victim, yaw 0; victim view yaw 0 (pev->angles yaw 0.000 = v_angle yaw 0.000 in both cells, victim facing the same way as the attacker, so backstab). Attack2 at row 300.

| capture        | attacker pitch | LINE frac / hg / ent    | contact point (end)      | victim hp after | damage                 | model         |
| -------------- | -------------- | ----------------------- | ------------------------ | --------------- | ---------------------- | ------------- |
| bs-y0-d24-pm10 | -10            | 0.917 / 1 (head) / 2    | (-1147.099,-896,-5.873)  | 100 to -680     | 780                    | 65 x 3 x 4    |
| bs-y0-d24-p30  | +30            | 0.609 / 3 (stomach) / 2 | (-1159.130,-896,-20.708) | 100 to -143     | 243 (243.75 truncated) | 65 x 3 x 1.25 |

Together with the control from stab-damage-unpinned.md (d24-p0, hg2 chest, 195 = 65 x 3 x 1.0) and the front-stab head (stab-y180-contact.md, d20, 260 = 65 x 4) the stab damage is 65 x backstab (3 if facing, else 1) x the standard hitgroup multiplier, and the backstab does not override the hitgroup multiplier: they stack. The 243.75 is truncated to 243 on the victim's health (100 - 243 = -143).

Limits: one sample per cell; attacker yaw 0 only (yaw symmetry assumed); arm and leg hitgroups not measured; the 4x at the head is a single cell.
