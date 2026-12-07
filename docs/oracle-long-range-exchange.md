# Oracle long-range hit/miss exchange (12 bots, aim_duztec)

> **ARTIFACT-DERIVED / SUPERSEDED-PENDING-RERUN**: this is a natural-run capture from the old rig, which carried g_flBotCommandInterval = 0.0f (aim spring frozen, bot think every frame; see docs/oracle-f10-view-spring.md and docs/oracle-visible-fire-cause.md, #710). Numbers below are NOT stock-ReGameDLL values until the stock 1.0/30.0 rerun (docs/oracle-stock-rerun.md, in progress) replaces them. Method and raw fixtures stand. Former label VERIFIED means only: measured as logged, under the artifact.

Rig: ReGameDLL source build (FIXES+ADD+API) on retail HLDS, 6T+6CT bots Duz1-12, all Default profile values (skill 0.5). 4 runs (h1-h4), window t=30..150 s, real time. Weapon state is whatever the bot buys; the weapon id and clip are logged per frame.

Hooks (rig only): `DUZDMG` line in `CBasePlayer::TakeDamage` (player.cpp, entry): time, victim, attacker, damage, damage type, hitgroup, victim hp/armor before the hit, attacker-victim distance. `DUZS` gained two fields: active weapon id and clip. Shots fired = clip decrement with the same weapon id between frames (reloads and switches excluded). Hits = DUZDMG with DMG_BULLET (bit 0x2) from a player. No m_iShotsFired counter exists in this source (player.h only has m_flLastFired), so the clip delta is the shot counter. Weapon-fire path not hooked, so a shot from a clip that is swapped in the same frame could be missed (5 shots logged with no enemy distance).

Engaged long-range stretch: contiguous frames, bot alive, IsAttacking() or IsEnemyVisible(), nearest-enemy distance >= 800 u. Analysis: `exchange.py.txt` (rename to .py to run). Per-stretch rows: `long-range-stretches.json`. Raw hits: `damage-h*.txt`.

## Results (stretches >= 3 s: 26 stretches, 143.3 s total)
- Shots fired 72, hits 18, hit rate 0.25. Damage dealt 518.3.
- Stretches of any length: 102. Longest 12.7 s (bot 10, 1029 u, 5 shots, 1 hit) and 11.9 s (bot 6, 1215 u, 28 shots, 5 hits, 235 dmg).
- 18 of 26 stretches >= 3 s fired zero shots; only 8 fired at all (recounted from the JSON). Bots stand with an enemy visible at >= 800 u and mostly do not fire.
- Whole window, all ranges: 1024 shots; by nearest-enemy distance bucket: 0-399 u 671, 400-799 u 245, 800-1199 u 78, 1200+ u 25. Bullet hits by attacker-victim distance bucket: 0-399 74, 400-799 31, 800-1199 18, 1200+ 15.
- Damage dealt by side (bullet, whole window, 4 runs): CT 107 hits / 3158.8 dmg, T 31 hits / 1108.6 dmg. Per-side split is across all ranges; the per-stretch split is in the JSON (bot id to side via DUZS team).
- No stretch shows damage taken by the shooter (measured under the artifact, JSON). That stretches end by kills is INFERRED, not measured.
- Per-side damage split is from the logs only (damage-h*.txt), not in the JSON.

Sources: bot attack fire gating in dlls/bot/states/cs_bot_attack.cpp (DUZATK lines on the rig), TakeDamage at dlls/player.cpp:909.
