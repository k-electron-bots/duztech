# punch-decay-2client: punch decay with mixed client msec (ledger row 1.301)

Rig build (cs.so md5): **81f85cbc8a107103f8a9069ab219fbdb**.

Verdict: **row 1.301 CONTRADICTED** (judge-accepted). The decaying player uses its OWN pmove frametime, not the previous player's, in both orientations. PM_DropPunchAngle (pm_shared.cpp:3005-3019) runs in each client's own PM_PlayerMove.

## Setup
- usp headshot at 193 u, victim hp 9999 armor 0 (kick not gated). bot_add creation, AI skipped under DUZ_DUEL, no bot AI.
- dc-a: shooter ent1 msec 40, fires stream rows 25-26; victim ent2 msec 10, idle (`dca.in1.csv` / `dca.in2.csv`).
- dc-b: shooter ent1 msec 10, fires stream rows 50-54; victim ent2 msec 40, idle (`dcb.in1.csv` / `dcb.in2.csv`).

## MEASURED
- Kick vector (x=-12, z=-9), len 15 exactly. Shared-norm decay: z/x ratio 0.75 maintained through the whole decay (the whole (x,y,z) vector is scaled by one norm).
- dc-a (victim msec 10): len 15 -> 14.825 first observed (one decay between set and next out row), then drop 0.174125/row over dt=0.01 = (10 + 0.5*len) * 0.01 exactly at %.4f. Previous-player model (ent1 at 40 ms) predicts 0.70/row; fails.
- dc-b (victim msec 40): len 15 -> 14.30, drop 0.686/row over dt=0.04 = (10 + 0.5*len) * 0.04 exactly. Previous-player model (ent1 at 10 ms) predicts 0.174/row; fails.
- Per-ent grid clocks diverge when msec differs: the kick prints at shooter-grid t=201.0000 (dc-a) = victim-grid 200.26, and shooter-grid 200.5000 (dc-b) = victim-grid 202.04. gpGlobals->time inside a client's PM is that client's grid clock.

## Harness rule (mixed-msec cells)
Stream row counts must cover the SHARED engine-frame window, not each client's own grid window. Per-ent grid clocks advance at each client's own msec per shared engine frame: a 100-row msec 40 victim stream exhausts at engine frame 100, so a shooter firing at its own rows 100+ lands after the victim's last logged row (the first dc-b design missed the kick this way; the victim's out csv legitimately showed all-zero punch). Fire rows must be placed so the victim still has stream rows left at the shared engine frame of the shot.

## Repeatability
n=2 per orientation, byte-identical: out csvs excluding the time column; DUZKICK/DUZDMG lines with t stripped.
