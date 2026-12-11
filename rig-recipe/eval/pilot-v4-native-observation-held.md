# Native observation addendum (held, design only)

This is separate from the bounded replica input control. Its success would not establish reference start/freeze, matching inventory, event attribution or pilot readiness. Do not change a native preset, launcher, DLL or archived rig for this design.

## Two clocks and the before-command boundary

The current native bridge `Frame` calls neutral `PLAYER_RUN_MOVE` while a roster joins or the ready gate is false. That occurs before it connects and emits wire tick 0. Its ready gate checks game-started, reset, round win status and living roster; it does not establish the first engine frozen frame. Source therefore does not justify treating wire tick 0 as untouched spawn state or assuming a six-second cvar implies six seconds at the command boundary.

Propose an opt-in read-only observer that opens its evidence stream before ordinary bot creation, then records three different boundaries: (1) native normal spawn/equip has returned for each seat, (2) the ordinary freeze flag/time endpoints, and (3) the first actual bridge command boundary. Give every record a side/attempt, monotone ordinal, raw engine time/frame and the bridge command coordinate only if it exists. Preserve the count and timing of existing pre-bridge neutral commands without adding any or changing how they run. Read initial effective config, all slots, item classes, clip/reserve and complete ammo pools, armor/type/helmet, origin/view/health, and exact roster/team. Record normal equip pickup and armor notices separately. Compare before-command setup and first owned command boundary, not two snapshots aligned only by a label.

## Freeze acceptance and cause correlation

Observe `OnRoundFreezeEnd` and ordinary rules state before/after the transition. Do not call the function or inspect it by replaying its RNG behavior; it performs normal game work itself. Preserve visible startup delays and clock values, including engine-frame duration versus requested command msec. In a separately approved off-slate control, predeclare limited ordinary commands that establish actual move/fire gating and allowed view/switch behavior before/after the transition. A six-second cvar readback without this trace is not proof. Keep the candidate non-default Kevlar and six-second config unset pending its own reviewed hash. Distinguish first fresh spawn from the possible damaged-survivor refill and ordinary respawn; don't use a first-round match to clear later rounds.

For events, preserve original trace-hit, applied damage and kill stages. The kill record should read actual inflictor identity/class/relation and engine-resolved name already passed to `SendDeathMessage`; it must not resample the current held weapon as authoritative cause. Player-as-inflictor name fallback stays visibly labeled. Correlate unique shot/damage provenance to the same victim, with command and event ordering; absent or ambiguous provenance is explicitly unknown. Keep setup notices outside the gameplay event ledger without suppressing either. Require reviewed kind-specific normalization and first-round terminal linkage before any agreement claim.

## Review boundary

The next artifact can be a source-only observer patch and fake/saved-stream validation after independent code-scope approval. Native execution remains separately blocked until exact source, new DLL bytes, disabled/inert baseline behavior, isolated pre-run hashes, approved preset and stop conditions are reviewed. Preserve current v4, archived v3 and historical Stage 1 pins. No game-state writes, engine run, settings change, paired pilot, rerun or hours are authorized here.
