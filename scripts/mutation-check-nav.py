#!/usr/bin/env python3
"""Nav/follower mutation check: each mutation must make the nav tests fail. Usage: python3 scripts/mutation-check-nav.py"""
import os, subprocess, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
N = root / 'packages/sim/src/nav.ts'
B = root / 'packages/sim/src/botnav.ts'
M = [
 ('graph load drops jump edges', N, 'jump: e[2] === 1,', 'jump: false,'),
 ('graph load drops risky cost', N, 'risky: e[6] === 1,', 'risky: false, cost: 1,'),
 ('jump launch ignores position (tolerance 4 -> 40)', B, 'f.idle > 60 ? 6 : 3', 'f.idle > 60 ? 80 : 40'),
 ('jump launch ignores momentum', B, 'if (speed > 12)', 'if (false)'),
 ('ledge guard off', B, 'if (!probe(px, py, m.pos[2]))', 'if (false)'),
 ('jump never pressed', B, 'jump: t === edge.jumpAt,', 'jump: false,'),
 ('crouch never pressed in the air', B, 'duck: edge.duckAt >= 0 && t >= edge.jumpAt + edge.duckAt && !m.onGround,', 'duck: false,'),
 ('wrong launch heading', B, 'yaw: edge.yaw,\n      jump: t === edge.jumpAt,', 'yaw: edge.yaw + 90,\n      jump: t === edge.jumpAt,'),
 ('nearest() ignores radius', N, 'let bd = maxDist * maxDist', 'let bd = Number.POSITIVE_INFINITY'),
 ('gen: landing-speed cap off', N, 'const NAV_MAX_LAND = 420', 'const NAV_MAX_LAND = 4200'),
 ('gen: supported() always true', N, '    if (!tr.startSolid && tr.fraction >= 1) return false\n', ''),
 ('gen: drift limit off', N, 'if (lat > 10) return null', 'if (lat > 1000) return null'),
 ('gen: phase-2 robustness bypassed', N, 'if (!jumpRobust(map, a.pos, yaw, at, dk, b.pos))', 'if (false)'),
 ('gen: phase-1 robustness bypassed', N, 'if (!j || !edgeRobust(map, a.pos, d, len, at, dk, j.pos)) return false', 'if (!j) return false'),
 ('gen: settle accepts standing in water', N, 'return m.onGround && m.waterLevel === 0 ? m : null', 'return m.onGround ? m : null'),
 ('gen: target-column check off', N, '> 14) continue', '> 4000) continue'),
 ('gen: nodes merge at any height', N, 'pos[2] - p[2]) <= 20) return { id, fresh: false }', 'pos[2] - p[2]) <= 2000) return { id, fresh: false }'),
 ('gen: prune keeps everything', N, 'if (Number.isFinite(fwd[n.id] as number) && seen[n.id])', 'if (true)'),
]
lo, hi = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (0, len(M))  # optional slice, to keep a run short
fails = 0
for name, f, a, b in M[lo:hi]:
    src = f.read_text()
    if a not in src:
        print(f'SKIP (pattern gone) {name}'); fails += 1; continue
    f.write_text(src.replace(a, b, 1))
    try:
        gen = name.startswith('gen:')
        env = dict(os.environ, NAV_VERIFY='1') if gen else os.environ
        tests = ['test/nav-gen.test.ts'] if gen else ['test/nav.test.ts', 'test/botnav-unit.test.ts']
        r = subprocess.run(['pnpm', '--filter', '@duztech/sim', 'exec', 'vitest', 'run', *tests], cwd=root, capture_output=True, text=True, env=env)
    finally:
        f.write_text(src)
    killed = r.returncode != 0
    print(('KILLED   ' if killed else 'SURVIVED ') + name)
    fails += 0 if killed else 1
sys.exit(1 if fails else 0)
