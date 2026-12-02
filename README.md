# duztech

A blocky reference game replica that runs in the browser. Aim-mode first:
fixed loadouts, reference engine-style movement, reference game spread and recoil, a 26-weapon
roster, room-code multiplayer up to 6v6.

Map: **arena-style** original geometry. The real arena was made by
Marcus Kultti. This repo does not copy its geometry.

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
