# duztech

A browser first-person arena shooter. Aim mode: fixed loadouts, tactical-shooter
movement, spread and recoil, a 24-firearm roster plus knife, room-code multiplayer up to 6v6.

Map: rebuilt as blocks from the measured geometry of the community map by
Marcus Kultti (https://gamebanana.com/mods/94361), licensed CC BY-NC-ND 4.0.
Attribution is shown in the game. duztech is an unofficial fan project.

## Run it

```bash
pnpm install
pnpm --filter @duztech/client build
pnpm --filter @duztech/server start   # http://localhost:8080
```

Open the page, pick **Practice vs bots** or **Host a room** and share the
5-letter code.

## Layout

| Path | What |
| --- | --- |
| `packages/sim` | Shared movement, weapons, hit math. Runs on client and server. |
| `packages/protocol` | zod message schemas. |
| `apps/server` | Authoritative WebSocket server and static host (Render). |
| `apps/client` | Three.js client. |
| `docs/` | Vision, specs, ADRs, roadmap, changelog. |

Dev rules: `AGENTS.md`.
