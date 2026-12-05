# USP hitgroup multipliers + range falloff captures (rig 12-05)

Rows 1.32 (hitgroup multipliers) and 1.80 (per-gun range falloff), fresh captures
committed as fixtures per the 12-05 provenance ruling.

Setup: replay bot (attacker) + passive bot (victim) on the private test map,
both pinned via DUZ_SETPOS / DUZ_V2_POS, bot_stop 1, USP via DUZ_GIVE comma
form. Attacker eye offset assumed origin+16.97 (matches the melee captures).

## Hitgroup set (40u, attacker directly behind victim, yaw 0)

| capture        | aim (rel origin)    | victim hp | damage | implied                    |
| -------------- | ------------------- | --------- | ------ | -------------------------- |
| usp-hg-head    | +25 (head center)   | -32       | 132    | trunc(base) x 4            |
| usp-hg-chest   | +14 (chest center)  | 67        | 33     | x 1                        |
| usp-hg-stomach | +4 (stomach center) | 59        | 41     | trunc x 1.25 = 41.25 -> 41 |
| usp-hg-leg     | -25 (calf)          | 76        | 24     | trunc x 0.75 = 24.75 -> 24 |

Base at 40u = 33.37 (34 x 0.79^0.08), trunc-before-multiply confirmed:
chest 33, head 132 = 33x4 (not 133 = trunc(33.37x4)).
Multiplier set head 4 / chest 1 / stomach 1.25 / legs 0.75 CONFIRMED on the binary.

## Range falloff (N-S clean lane, chest aim, single shot)

| capture      | distance | victim hp | damage |
| ------------ | -------- | --------- | ------ |
| usp-fall-256 | 256u     | 74        | 26     |
| usp-fall-512 | 512u     | 74        | 26     |

ANOMALY: identical damage at both distances, and 26 fits no single-hitgroup
reading of rangeMod 0.79 (expected chest 30 at 256u, 26 at 512u). Victim
punch angle 0,0 on both hits. Possible arm hits with a wrong effective
distance, or rangeMod differs from the quoted 0.79 (issue #4, tier-2). Needs
a denser distance ladder (64/128/384) with DUZ_TRACE hitgroup print before
row 1.80 can re-label VERIFIED.
