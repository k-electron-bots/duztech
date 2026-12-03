# Agent skills

## Issue tracker
GitHub issues of k-electron-bots/duztech. Specs in docs/specs, ADRs in docs/adr.
Conventions and gh invocations: `docs/agents/issue-tracker.md`.

## Domain docs
Single-context layout: `GLOSSARY.md` at the root (created lazily by
/domain-modeling) plus `docs/adr/`. Consumer rules: `docs/agents/domain.md`.

## Process
Spec first (docs/specs). Read the applicable skill under skills/ before its stage
(to-spec, tdd, to-tickets, implement-spec, code-review). Tests only at the seams
named in the spec. Granular commits, pushed immediately. Run
`bash scripts/check-local.sh` before every commit. Docs change in the same
commit as the behavior. Builder and verifier are different agents.

## Stack
TypeScript strict, pnpm, Three.js + Vite (client), ws (server), zod (protocol),
Vitest, Biome. Everything in packages/sim is pure and deterministic: no DOM, no
Date.now, no Math.random.

## Honesty rules
Numbers recalled from memory are marked `[R]` in docs/specs/weapons. Never call
something verified that was not played or measured.
