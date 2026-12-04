#!/usr/bin/env python3
"""Nav/follower mutation check: each mutation must make test/nav.test.ts fail. Usage: python3 scripts/mutation-check-nav.py"""
import subprocess, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
N = root / 'packages/sim/src/nav.ts'
B = root / 'packages/sim/src/botnav.ts'
M = [
 ('graph load drops jump edges', N, 'jump: e[2] === 1,', 'jump: false,'),
 ('graph load drops risky cost', N, 'risky: e[6] === 1,', 'risky: false, cost: 1,'),
 ('jump launch ignores position (tolerance 4 -> 40)', B, 'f.idle > 60 ? 8 : 4', 'f.idle > 60 ? 80 : 40'),
 ('jump launch ignores momentum', B, 'if (speed > 25)', 'if (false)'),
 ('ledge guard off', B, 'if (!probe(px, py, m.pos[2]))', 'if (false)'),
 ('jump never pressed', B, 'jump: t === edge.jumpAt,', 'jump: false,'),
 ('crouch never pressed in the air', B, 'duck: edge.duckAt >= 0 && t >= edge.jumpAt + edge.duckAt && !m.onGround,', 'duck: false,'),
 ('wrong launch heading', B, 'yaw: edge.yaw,\n      jump: t === edge.jumpAt,', 'yaw: edge.yaw + 90,\n      jump: t === edge.jumpAt,'),
 ('nearest() ignores radius', N, 'if (d < bd) {\n        bd = d\n        best = n.id', 'if (false) {\n        bd = d\n        best = n.id'),
]
fails = 0
for name, f, a, b in M:
    src = f.read_text()
    if a not in src:
        print(f'SKIP (pattern gone) {name}'); fails += 1; continue
    f.write_text(src.replace(a, b, 1))
    try:
        r = subprocess.run(['pnpm', '--filter', '@duztech/sim', 'exec', 'vitest', 'run', 'test/nav.test.ts'], cwd=root, capture_output=True, text=True)
    finally:
        f.write_text(src)
    killed = r.returncode != 0
    print(('KILLED   ' if killed else 'SURVIVED ') + name)
    fails += 0 if killed else 1
sys.exit(1 if fails else 0)
