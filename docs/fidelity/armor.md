# Kevlar damage ratios (spec, issue #26)

Tags: VERIFIED = measured on the stock reference server (rig). Desktop only.

## Model

Per weapon (chest hitgroup, vest, helmet irrelevant for chest):

```
health = raw x ratio(weapon)
armor points -= (raw - health) x 0.5      (floored at 0 armor; when armor runs out, health takes raw - 2 x remaining armor)
```

| weapon | ratio | rig raw | rig health | rig armor consumed | sim (raw floored) |
|---|---|---|---|---|---|
| USP | 0.500 | 31.99 | 16.0 | 8.0 | 32 -> 16.0 / 8.0 |
| M4A1 | 0.6775 | 30.99 | 21.0 | 5.0 | 31 -> 20.99 / 5.0 |
| AWP | 0.974 | 113.99 | 111 (kill) | 2.0 | 114 -> 111.04 / 1.48 |

- The binary does not use the sources' global armor ratio 0.5. The per-weapon armor penetration is
  part of the measured composite. M4A1 is a bracket (0.667-0.678, integer hp quantization): 0.677 is
  the issue's value, not a tighter fit.
- Before this change M4A1 used 0.7 and AWP 0.975 (USP already 0.5). The other weapons keep their
  recalled ratios ([R], unverified).
- Helmet and head behavior is measured separately (row 1.36), unchanged here.

## Armor reads truncated

The rig reads armor as a truncated float: AWP 98.52 reads 98, which is the '2.0 consumed' (not a
different rule). Under truncation M4A1 at 0.677 leaves 94.99 and reads 94 where the rig reads 95, so the
ratio is likely about 0.6773-0.678; 0.6775 is used (health 21.0025 reads 21, armor 95.001 reads 95).
The snapshot and HUD now floor armor instead of rounding.

## Former open note (resolved by the above)

AWP 1.48 consumed reads as 2.0 after truncation (98.52 -> 98). Matches; builder re-checking AWP at armor 50 and consecutive shots on the rig.

## Evidence

`packages/sim/test/armor-ratios.test.ts`: ratios pinned; USP 16/8; M4A1 21/5 over 3 shots to armor
85; AWP one-shot kill at armor 100; armor points = 0.5 x absorbed; no-armor and exhaustion branch.
Mutation (M4A1 0.677 to 0.7) fails tests.
