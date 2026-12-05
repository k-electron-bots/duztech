# Orchestrator handoff (fidelity audit)

For the next orchestrator. Written Dec 3, 2026, 3:35 PM EST. Read `docs/fidelity-coverage.md` first; it is the source of truth for row status. This file covers what that doc does not.

## Goal and bar
- Karim's bar: the game is indistinguishable, in gameplay, from the reference tactical shooter on the arena. Exact match on all gameplay except no buy phase.
- Work the gap queue continuously: verify, spec, ticket, implement (fresh implementer), review, merge, deploy. Stop only when every in-scope row is VERIFIED or explicitly accepted-as-unknown with a recorded reason.
- Scope: four guns (glock, USP, M4A1, AWP), no buy store, desktop only. Blue = west, Red = east.

## Evidence tiers
- VERIFIED: measured on the stock reference server on a private rig (tier A). Fidelity claims cite those numbers.
- [R]: read in the published reverse-engineered server sources. Lower tier. The measured binary beat the sources whenever they differed (landing punch gate 296 not 250, armor exhaustion, glock burst 10 ms).
- [U]: lives in the closed client or engine. Record a value and the reason; never mark it VERIFIED.
- Never invent a number. Never present unverified work as done.

## The private rig (not in this repo)
The measurement rig is a stock server plus a small plugin that scripts a fake client and logs per-tick state to CSV. It lives only in the orchestrator's private workspace and must stay out of this repo. The private handoff note with exact paths and run commands sits next to the rig in the orchestrator's private workspace (file ORCHESTRATOR-PRIVATE-HANDOFF.md, beside the running log WEAPON-NOTES.md). If you cannot find it, ask the parent agent for the path.
Rig limits found so far: a fake client cannot fire after a mid-round weapon switch (deploy timing is [R]); fake-client fall damage via TakeDamage does not fire (use real falls); the plugin's float print is low at |x| >= 1000.

## Pipeline rules
- Spec, then tickets, then a fresh implementer (the parent spawns it), then review, then merge.
- A ticket must be self-contained: the implementer cannot see the rig. Paste the numbers into the ticket.
- Open decisions go to the parent with facts already looked up; the parent carries them to the judge or to Karim. Karim does not answer grilling directly. Judge and changelog agents are reachable only through the parent.
- Report after each finished item. Milestones only, concise.
- Push as the bot identity (k-electron-ai) to the k-electron-bots org only. Spend no money.
- Repo wording: never use the banned words (the game's brand name, the engine name, the server names, the publisher name, the map name, the trademarked abbreviation). Say "the reference game", "the arena", "stock reference server", "published reverse-engineered server sources". Keep the Marcus Kultti attribution, do not name the map.
- Deploys: the bot account owns the Render service; the dashboard deploy page is the truth.

## Standing rulings
Karim:
- "Decompile it and change one pixel if you must." He accepted the license risk for the port.
- Match real rounds. Skip only buy/economy. Survivors keep weapons; dead players get the default loadout. Freeze time 6 s is fine (Dec 3, 1:47 PM).
- Armor at spawn, RULED 2026-12-04 (Karim, via parent): everyone gets kevlar (armor 100, NO helmet) with each default loadout since there is no buy phase; survivors keep what they carry. Recorded as row 1.171 [U] in fidelity-coverage.md (PR #189). The earlier free armor + helmet interim is superseded.
- He has NOT ruled on spectating; spectate-when-dead is [R] (source), not his ruling.
Judge (via parent):
- Team balance: join/switch limit ported (#41), forced autobalance ported as an opt-in room setting (row 1.175, off by default).
- Dropped weapon pickup: match (#44).
- Interp 0.1 s, accept-as-unknown [R], one constant; lag-comp rewind must use the same value (#49). Tune to 0.05 only if the playtester reports lag.
- Client-only rows 1.43, 1.53-1.56, 1.66, 1.68 approved as accept-as-unknown with placeholders. 1.65 "single light by eye" rejected. 1.51/1.96/1.97/1.58/1.59 need upgrades from source.
- Swim: minimal model; water sounds cheap splash/muffle only.

## Open items and next steps
1. Karim product calls waiting at the parent: armor-at-spawn, forced autobalance, radar (1.92), original textures and lightmaps (1.65; the renderer is flat colors, ADR 0003/0004 recorded this, matching the look reverses it. My recommendation: bundle them).
2. Rig-measure wall penetration for the wall material (two variants) and sandbags. The sim treats every arena texture as concrete by default (penetration.ts), so these are the gameplay-relevant measurements left.
3. Row 1.58 viewmodel position per weapon at fixed FOV (upgrade pending). Row 1.59 cl_bob: 0.01 (DECIDED 2026-12-05, judge), an earlier 0.002 had no source.
4. Row 1.12 drowning: air 12.0 s, then one hit per ~1.05 s, damage up to 5 per hit, measured; the first-hit 2/3/4 ramp and surfacing recovery are not resolved. Part of #43.
5. Row 1.103 reserve ammo through restart is a rig limitation, recorded.
6. Open tickets: #40, #53 (shot feedback, top priority), #56, #60, #62. #43 swim lane is in progress. Check `gh issue list` for the rest.
7. Re-enumeration: grep the coverage doc for UNCHECKED and GAP; the three-list enumeration method is in the doc header. After each batch, recount VERIFIED / [R] / replica-ported / open / unchecked and report the ledger to the parent (verified percentage goes to the changelog agent through the parent).

## Things learned that the coverage doc does not say
- The edge-run "slope" divergence was a water trench (surface z -64). Check water level before calling anything a slope.
- Jump in water: the press tick sets vz to 100 x 0.96; no re-boost while held; the sink resumes abruptly 18 ticks after the press (rig swim trace).
- Footsteps: no sound at speed <= 150 u/s, so walking and crouch-walking are silent (#60).
- Scoring: team kill and console kill are -1 frag (#57). World, fall and drown deaths leave the victim frags unchanged in stock source (fix pending, #183 pin).
- The security layer flagged repo text that said "KARIM RULED" on a row he never ruled on; row 1.15 was corrected. Do not record a ruling in the repo unless it traces to his own message.

## Tickets filed by this orchestrator
#32 #33 #39 #40 #41 #42 #43 #44 #48 #49 #53 #56 #57 #60 #62 (see each ticket for the numbers and sources).
