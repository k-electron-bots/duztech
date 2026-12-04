#!/usr/bin/env bash
# Local CI (GitHub Actions budget is exhausted: run everything here).
set -euo pipefail
cd "$(dirname "$0")/.."
npx biome format . 
pnpm typecheck
pnpm lint
pnpm test
# The committed nav graph must equal a fresh generation (about a minute).
NAV_VERIFY=1 pnpm --filter @duztech/sim exec vitest run test/nav-gen.test.ts
pnpm build
