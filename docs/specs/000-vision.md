# duztech: product vision

Owner request (WhatsApp 2026-12-02 18:32): replicate reference game with its
mechanics, gunplay, weapons and every other aspect, with code-share (room-code)
multiplayer for arena, playable in the browser in up to 6v6.

## Decisions already made with the owner
- BlockArena reference: blockarena.puter.com. Borrow the invite-code flow, offline
  bots, blocky look. Do not borrow P2P networking.
- Map: arena-style original geometry, credit Marcus Kultti (real map is
  CC BY-NC-ND 4.0 per combatskirmish.net, not confirmed on GameBanana). No BSP
  measuring. Owner may override to exact copy.
- Aim-mode first: no buy menu, economy or bomb in phase 1.
- Authoritative Node WebSocket server on Render free tier, room codes.

## Fidelity targets (phase 1)
1. Movement: reference engine pmove semantics (friction, accelerate, air accelerate,
   bhop slowdown, crouch, walk, step height).
2. Gunplay: separate spread and recoil, 140 u/s moving threshold, shot-count
   inaccuracy, hitbox multipliers, armor, range falloff.
3. Full table: 24 firearms + knife (grenades phase 3) with 1.6 prices, damage, magazine, RPM, speed.
4. Aim-mode rules: team deathmatch, short respawn, weapon pickups on stairs.
5. 6v6 over WebSocket: prediction, reconciliation, interpolation, lag comp.

## Known gaps (honest list)
- Exact recoil constants and reload times are partly recalled [R]. Tune by feel
  and replace with reference implementation values when read.
- Wall penetration, grenades, and buy-mode economy are later phases.
