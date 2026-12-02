#!/usr/bin/env bash
# Local CI (GitHub Actions budget is exhausted: run everything here).
set -euo pipefail
cd "$(dirname "$0")/.."
npx biome format . 
pnpm typecheck
pnpm lint
pnpm test
pnpm build
