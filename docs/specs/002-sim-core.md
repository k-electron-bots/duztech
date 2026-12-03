# Spec 002: Sim core (movement, gunplay, damage)

## Problem
The game needs one deterministic implementation of reference game movement and gunplay
that client prediction and the authoritative server both run.

## Solution
`@duztech/sim`: pure TypeScript, fixed 100 Hz tick, Z-up source units, no DOM, no
clock, no Math.random (seeded Rng).

## User stories
1. As a player, I run, walk (shift), crouch and jump with reference engine feel.
2. As a player, I can air strafe and bunny hop; hopping faster than 1.2x max speed is slowed.
3. As a player, moving makes me inaccurate about 10x, jumping worse; walking is accurate.
4. As a player, spraying grows spread by shot count and my view kicks up with random sideways drift.
5. As a player, headshots do 4x, stomach 1.25x, legs 0.75x, armor absorbs per weapon ratio.
6. As a player, each of the 24 firearms and the knife has its real price, damage, magazine, RPM, speed.
7. As a sniper, crouched scoped AWP is perfectly accurate and unscoped shots are sloppy.

## Seams (the only places tests live)
- Movement: `stepPlayer(world, state, cmd, maxSpeed)` observed through position/velocity.
- Gun: `tryFire`, `tickGun`, `startReload`, `currentSpread` observed through rays, ammo, punch.
- Damage: `traceShot`, `computeDamage` observed through hit result and health/armor numbers.

## Acceptance
Tests green with expected values from worked examples, never recomputed like the code.
Open items [R]: recoil constants, reload times, range modifiers, bhop cap. Tune by feel.
