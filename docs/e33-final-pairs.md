# E33 final probe pairs (after the pinned verification pass, 2026-12-05)

Single source of truth for the final pair list; ADR 0004 (E33 sections) references this file. Positions are feet coordinates, immutable. Derived light values are NOT recorded here (private, never committed); only the geometry, the category and the outcome.

Pass: tools/e33/verify_pairs.py on the judge-signed-off route-(a) derived file. Judge accepted the pass and locked the human subset 2026-12-05.

- Bands from the 294-point standable grid: A bottom quartile (<= q1), B top quartile (>= q3), C between, D exempt. Inclusive at the edges.
- Category A: pairs 1, 2 confirmed, 3-6 failed; B: 7, 11, 12 confirmed, 8-10 failed; C: 14, 15, 17, 18 confirmed (4 of 6, no fill), 13 and 16 failed (exactly at q3); D exempt.
- Fills (same sha256 order, band condition replaces geometry; confirmed pairs never move): 4 in A, 3 in B. Fill pairs have no id.
- Final human subset (Karim screenshots): {1, 2, 7, 15, 17, 24}.

| id | category | attacker feet | victim feet | origin | human subset |
|---|---|---|---|---|---|
| 1 | A-deep-shade-victim-lit-attacker | (-992, 480, 224) | (-1024, 384, 224) | pinned PR #310 | YES |
| 2 | A-deep-shade-victim-lit-attacker | (-1408, -384, -64) | (-2560, -128, 48) | pinned PR #310 | YES |
| fill | A-deep-shade-victim-lit-attacker | (-1088, -576, -4) | (-1344, -912, 32) | fill |  |
| fill | A-deep-shade-victim-lit-attacker | (-1280, -1024, 224) | (-2304, -512, 0) | fill |  |
| fill | A-deep-shade-victim-lit-attacker | (-1920, -128, -64) | (-1024, -128, 48) | fill |  |
| fill | A-deep-shade-victim-lit-attacker | (-2048, 256, 224) | (-2304, 896, 224) | fill |  |
| 7 | B-lit-victim-shade-attacker | (-2560, -384, -64) | (-2432, -1024, 224) | pinned PR #310 | YES |
| 11 | B-lit-victim-shade-attacker | (-2560, 896, 224) | (-1536, 768, 224) | pinned PR #310 |  |
| 12 | B-lit-victim-shade-attacker | (-2304, 256, 224) | (-1408, 512, 224) | pinned PR #310 |  |
| fill | B-lit-victim-shade-attacker | (-1664, 896, 224) | (-896, -768, 224) | fill |  |
| fill | B-lit-victim-shade-attacker | (-2176, -1024, 224) | (-1280, 256, 224) | fill |  |
| fill | B-lit-victim-shade-attacker | (-896, -768, 224) | (-1792, 768, 224) | fill |  |
| 14 | C-boundary-ladder | (-2688, -640, 224) | (-2304, -256, -64) | pinned PR #310 |  |
| 15 | C-boundary-ladder | (-896, -512, 224) | (-2368, -672, 0) | pinned PR #310 | YES |
| 17 | C-boundary-ladder | (-1152, -1024, 224) | (-2050, -672, 0) | pinned PR #310 | YES |
| 18 | C-boundary-ladder | (-896, -896, 224) | (-2304, -128, -64) | pinned PR #310 |  |
| 19 | D-long-sightline | (-2688, -512, 224) | (-1152, -256, -64) | pinned PR #310 |  |
| 20 | D-long-sightline | (-1024, -640, -4) | (-2560, 0, 176) | pinned PR #310 |  |
| 21 | D-long-sightline | (-2688, -512, 224) | (-1920, 896, 224) | pinned PR #310 |  |
| 22 | D-long-sightline | (-1792, 768, 224) | (-2688, -896, 224) | pinned PR #310 |  |
| 23 | D-long-sightline | (-2560, -1024, 224) | (-1024, -704, -4) | pinned PR #310 |  |
| 24 | D-long-sightline | (-2528, 608, 224) | (-896, -384, 224) | pinned PR #310 | YES |

Failed original pairs (3, 4, 5, 6, 8, 9, 10, 13, 16) stay in the pinned list of PR #310 as history and are not part of the final set.
