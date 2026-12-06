# duztech

### [Play now: https://duztech.onrender.com](https://duztech.onrender.com)

No install, no account. Open the link in a desktop browser and you are in.

A first-person arena shooter that runs in your browser. Fixed loadouts, tight
tactical-shooter movement, real spread and recoil, and rounds that end when a
team is eliminated.

## How to play

1. Open **https://duztech.onrender.com**.
2. **Create a room** to play. Empty slots fill with bots, so it works solo too.
3. You get a 5-letter room code. Send it to friends, they enter it on the same
   page, and you are all in one match. Up to 6v6, bots fill empty slots.

Desktop browser with a mouse and keyboard. The free host sleeps when idle, so
the first load can take 30 to 60 seconds.

## What is in it

- Room-code multiplayer, up to 6v6, with an authoritative server.
- Knife, USP, Glock-18, M4A1 and AWP, with per-gun spread, recoil, falloff and wall
  penetration.
- Bots fill empty slots, with difficulty levels and a team size you pick.
- Team radar, scoreboard, spectating, and round flow with freeze time.

## Run it yourself

```bash
pnpm install
pnpm --filter @duztech/client build
pnpm --filter @duztech/server start   # http://localhost:8080
```

## Repo layout

| Path | What |
| --- | --- |
| `packages/sim` | Shared movement, weapons, hit math. Runs on client and server. |
| `packages/protocol` | zod message schemas. |
| `apps/server` | Authoritative WebSocket server and static host (Render). |
| `apps/client` | Three.js client. |
| `docs/` | Specs, ADRs, roadmap. |

Contributor rules: `AGENTS.md`. Open work is tracked in GitHub issues.

## Credits

Map geometry by Marcus Kultti, licensed CC BY-NC-ND 4.0. Attribution is shown
in the game.
