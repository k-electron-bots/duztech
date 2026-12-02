# ADR 0001: Stack
Three.js + Vite client, TypeScript everywhere, pnpm monorepo, zod protocol,
Vitest, Biome. Rationale: owner's standing stack (TypeScript, pnpm, zod, Render);
a 3D game needs a 3D renderer (PixiJS was Enclave-only). No physics engine:
custom swept-AABB collision vs a box list, reference engine-like. Shared pure sim package
runs identically on client and server.
