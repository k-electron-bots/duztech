# 007 Bot fill and difficulty

The room host picks one team max size for both teams, whether empty slots fill with bots, and one of four difficulties. Humans can still join and replace bots.
Labels: [R] read from ReGameDLL_CS / the stock zBot BotProfile.db (regamedll/extra/zBot/bot_profiles.zip), [U] our own choice.

## Bot fill
- Host settings [U 2026-12-06, Karim: "instead of letting me add bot counts to teams, just have a 'team max size' that applies to both and 'fill empty slots with bots' that dynamically fills and prunes bots as player counts change"]: one team max size for both teams, 1 to 6, default 6; and a "fill empty slots with bots" toggle, on by default. Team cap stays 6 per side.
- With the fill on, each side is topped up with bots to the team max minus its humans: bots are pruned as humans join and topped up as humans leave. With the fill off, every bot is pruned and none join. Humans are never pruned: if the max drops below a side's human count that side's bots go to zero and its humans stay (no refusal). [U; this supersedes the earlier per-side bot counts. The reference has one `bot_quota` and balances sides itself; the closest quota semantics are `bot_quota_mode match`, which counts humans toward the quota [R: cs_bot_manager.cpp:1017-1031].]
- Bots only join once a human has picked a team [R bot_join_after_player = 1: cs_bot_manager.cpp:954-962]. A match never starts bots-only (the room's existing gate).
- A human who picks a full side (6) kicks one bot of that side to make room [R bot_auto_vacate = 1: client.cpp:2031, UTIL_KickBotFromTeam]. The bot_auto_vacate slot cap (cs_bot_manager.cpp:976) is irrelevant here. Without a bot to kick the side is full for them. The vacated slot is not refilled while the side is full; if the human leaves the side is topped up again.
- Cadence [R structure, 1.174a]: quota maintenance adds or kicks at most one bot per call (cs_bot_manager.cpp:1017-1075: an add ends the call, a kick returns), and the room makes one call per tick, so a fill or a cut trickles in tick by tick. The reference interval between calls is not measured and not claimed. A kick wins over an add within a call.
- Lowering the team max removes bots one per tick (a bot is removed, humans never). [R: surplus bots are kicked to maintain quota, cs_bot_manager.cpp:1033-1075.]
- The existing team limit rule (mp_limitteams 2, teamRefusal) is unchanged and counts bots.

## Difficulty
- Four levels, EASY / NORMAL / HARD / EXPERT = bot_difficulty 0..3 [R: cs_bot_manager.h:71-83].
- The reference picks a random unused BotProfile whose Difficulty flag matches the level (game_shared/bot/bot_profile.cpp ~575-610). The stock profile pool by template (profiles per level, from BotProfile.db): EASY = Easy 36 + Fair 23, NORMAL = Normal 22 + Tough 20 + Fair 23, HARD = Hard 14 + VeryHard 4 + Tough 20, EXPERT = Expert 10 + Elite 11. Each bot here draws a template with those weights (we do not have the individual names, weapon preferences or voices; the draw is per bot, seeded by the room).
- Template values (Skill, Aggression, ReactionTime, AttackDelay): Elite 100/100/0.2/0, Expert 90/90/0.2/0, VeryHard 80/80/0.25/0, Hard 75/75/0.25/0, Tough 60/60/0.3/0.35, Normal 50/50/0.4/0.7, Fair 25/30/0.4/1.0, Easy 0/20/0.5/1.5. The loader subtracts the 0.1 s think interval from ReactionTime (game_shared/bot/bot_profile.cpp:393-399), so the effective reaction is 0.1 to 0.4 s, in whole 0.1 s steps (the enemy queue rewinds round(reaction / 0.1) steps, cs_bot_vision.cpp:1079-1090).
- What each value changes in the reference, and what we port:
  - Skill, aim: SetAimOffset (cs_bot_weapon.cpp:179-217). accuracy = skill, but it improves while the view is still: focus time max(5 x (1 - skill), 2) s, capped at 0.75 once focused. Per-axis aim error is random in +-(range x (fov / default fov) x 0.1 x (1 - accuracy)); the goal re-rolls every 0.25 to 1 s and the offset follows it at 0.1 per bot step. On first sight of an enemy accuracy = skill / (1 + turn / 180) (cs_bot_statemachine.cpp:360). PORTED for profile bots (old fixed noise stays for plain numeric skill, which tests and old callers use). Smoothing is per sim tick here [U].
  - Reaction time: ported as the delay before the first shot after sight. The reference queues enemies and attends the one from reaction-time steps ago.
  - AttackDelay: no first shot until time-since-acquired reaches it (cs_bot_weapon.cpp:51). Ported as extra delay after the reaction time.
  - Skill, glance gap (1 - skill)^4 x rand(10, 30) s: already ported (botaround.ts).
  - Skill, dodge chance, jump dodge above 0.5, no band above 0.66, coward below: already used by botattack.ts.
  - Aggression: safe time 15 + 5 x aggression, chase time 2 + 2 x (1 - aggression), danger route cost, crouch-hold chance. Wired from the profile (before: fixed 0.5).
  - NOT ported: fast-target leading for skill > 0.5 (cs_bot_update.cpp ~100), notice chance scaled by skill (cs_bot_vision.cpp:1269, our bots see by view cone and line of sight), panic chance (1 - skill)^2 x 50 on losing the enemy, sniper pre-zoom above 0.4, silencer above 0.7, hide chance 25 + 100 x skill, underwater fire above 0.4, pistol vs rifle choice by skill, buying and radio (no buy phase). Teamwork, weapon preference, voice and skin are not ported.
- The host's difficulty applies to every bot at once (a bot is redrawn when the level changes) [U]; the reference only reads the level when a bot is added.
- Plain numeric skill still works: `botThink(game, p, rng, 0.4)` behaves as before (reaction (0.45 - 0.2 x skill) s, no attack delay, aggression 0.5).

## Auto team balance (mp_autoteambalance)
- A host checkbox, sent with the bots message (`autobalance`), on by default [R: the source default is on; Karim 2026-12-06 flipped the earlier [U] off-default to match]. Only the host's message applies it. It does nothing in a room without bots, and the checkbox is disabled while the fill is off.
- [R] multiplay_gamerules.cpp RestartRound ~1735-1770 and BalanceTeams ~1543-1640. The teams are counted once at each round restart. If the previous round was already counted unbalanced, the bigger team gives diff / 2 players (at most 4), newest first (highest id, the source's highest userid). The unbalanced counter is then fed from the count taken before moving anyone: |CT - T| >= 2 adds one, anything else resets it. Moving players does not recount, as in the source.
- Counts include bots. [U] only humans move; the fill then tops the sides back up to the team max. The cap of 4 cannot bite with at most 6 per side.
- Tests: packages/room/test/autobalance.test.ts, apps/server/test/server.test.ts (real socket). Coverage row 1.175.

## Not changed
- Round flow, scoring, team limit, human join rules. Bot AI beyond the profile values above.
