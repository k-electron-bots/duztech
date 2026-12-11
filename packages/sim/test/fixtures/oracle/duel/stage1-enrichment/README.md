# Stage 1 enrichment captures

Sims, not bots. `bot_add` creation, AI skipped under `DUZ_DUEL`, no bot AI. These are two additional measured cells, outside the frozen 40-cell Stage 1 manifest. Neither has a pre-existing same-cell fixture; there is no claim of byte identity to an earlier run or change to that manifest, its regeneration bar, or quarantine status.

Retail HLDS, aim_duztec, ReGameDLL source build (`cs.so` MD5 `ef677344f48de959b4e4afee38767605`, opt-in probes off). Same setup as `../stage1-capture`: ent1 T Glock18, health 100, ent2 CT USP, health 9999, no armor, default timebase 200, 10 ms commands. `streams.ts` from `aa07e025` generates the `p1-glock-v2` pair with client b padded; the four input SHA-256s were verified before running. Each cell ran twice, with identical decompressed out1/out2 and event captures. Events use the original Stage 1 extraction including frame-stripped `DUZPOSE` shot-hit lines. `md5sums-raw.txt` names uncompressed content.

| Cell   | Commands per entity per run | DUZDMG to ent2, r1/r2 | Raw hitgroup counts by ID 1–7, both runs | 9D     |
| ------ | --------------------------: | --------------------: | ---------------------------------------- | ------ |
| s29-l3 |                        5936 |               36 / 36 | 11, 4, 2, 7, 8, 2, 2                     | clears |
| s20-l4 |                        6940 |               43 / 43 | 5, 6, 1, 11, 13, 5, 2                    | clears |

Both clear the section 9D floor of at least 10 victim hits and at least 3 hit groups. Either raw hitgroup IDs or grouped limbs clear the same floor. This is coverage evidence, not a sim parity verdict.

| Seed / level | Ent1 input SHA-256                                                 | Ent2 input SHA-256                                                 |
| ------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 29 / 3       | `f2052e9e20cd8148e33ee8a07824e9ecb283f90984dd42b62e2903a02f31e205` | `08427a9eed996dabdc341a3ceeb68666363b3d714bb07eb72ce4436f7809352e` |
| 20 / 4       | `0cf2035d867cb0e5510df04fb6f85030e473131e6b62ca3695fad8157b644527` | `d529cea4a3d39d4e906497156f2e53aeb4b2bb850a6203b5b5e3945d993a4513` |
