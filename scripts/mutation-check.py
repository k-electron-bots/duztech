#!/usr/bin/env python3
"""Round-flow mutation check: each mutation must make the sim tests fail. Usage: python3 scripts/mutation-check.py"""
import subprocess, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
G = root / 'packages/sim/src/game.ts'
S = root / 'apps/client/src/spectate.ts'
C = root / 'packages/sim/src/constants.ts'
M = [
 ('dwell 3s -> 5s (sources say 5)', C, 'ROUND_END_DWELL_SECONDS = 3', 'ROUND_END_DWELL_SECONDS = 5'),
 ('dwell 3.0s -> 2.9s', C, 'ROUND_END_DWELL_SECONDS = 3', 'ROUND_END_DWELL_SECONDS = 2.9'),
 ('freeze 6s -> 5s', C, 'FREEZE_SECONDS = 6', 'FREEZE_SECONDS = 5'),
 ('default spare mags 2 -> 6', C, 'DEFAULT_SPARE_MAGS = 2', 'DEFAULT_SPARE_MAGS = 6'),
 ('reserve carry-over: zeroed (rig number)', G, 'kept.reserve\n', '0\n'),
 ('clip carry-over: refill to magazine', G, '          g.ammo = old.ammo\n', ''),
 ('survivors lose their weapons (default loadout for all)', G, 'const k = kept.get(p.id)', 'const k = undefined as ReturnType<typeof kept.get>'),
 ('dead players keep weapons', G, 'if (p.alive) kept.set', 'if (true) kept.set'),
 ('spawn reset: survivors not teleported', G, '      this.spawn(p)\n      const k = kept.get(p.id)', '      if (!kept.has(p.id)) this.spawn(p)\n      const k = kept.get(p.id)'),
 ('mid-round respawn allowed', G, "if (this.phase === 'freeze') {\n          this.spawn(p)", 'if (true) {\n          this.spawn(p)'),
 ('win needs BOTH teams dead', G, 'if (alive.T && alive.CT) return', 'if (alive.T || alive.CT) return'),
 ('draw scores the other team', G, "if (winner !== 'draw') this.score[winner]++", "this.score[winner === 'draw' ? 'T' : winner]++"),
 ('time expiry ends the round', G, "if (this.phase === 'live') this.checkElimination(ev)", "if (this.phase === 'live' && this.tick >= this.freezeUntilTick + 30000) { this.phase = 'dwell'; this.dwellUntilTick = this.tick + 300; this.roundWinner = 'draw' }\n    if (this.phase === 'live') this.checkElimination(ev)"),
 ('freeze does not block movement/fire', G, 'if (frozen) {', 'if (false) {'),
 ('pickups not reset per round', G, 'this.pickupTaken.fill(false)', ''),
 ('silencer state lost at restart', G, 'g.silenced = old.silenced', 'g.silenced = false'),
 ('reload accepted during freeze', G, '        p.move.pitch = inp.cmd.pitch\n        continue\n      }\n      const g = this.gun(p)', '        p.move.pitch = inp.cmd.pitch\n        const fg = this.gun(p)\n        if (fg && inp.reload && !p.prevReload) startReload(fg, this.tick)\n        continue\n      }\n      const g = this.gun(p)'),
 ('scope accepted during freeze', G, '        p.move.pitch = inp.cmd.pitch\n        continue\n      }\n      const g = this.gun(p)', '        p.move.pitch = inp.cmd.pitch\n        const fg = this.gun(p)\n        if (fg && inp.scope && !p.prevScope) secondaryAttack(fg, this.tick)\n        continue\n      }\n      const g = this.gun(p)'),
 ('weapon switch blocked during freeze', G, "      const frozen = this.tick < this.freezeUntilTick\n", "      const frozen = this.tick < this.freezeUntilTick\n      if (frozen) { p.move.yaw = inp.cmd.yaw; p.move.pitch = inp.cmd.pitch; continue }\n"),
 ('late joiner spawns mid-round', G, "if (this.phase === 'freeze') {\n          this.spawn(p)", "if (this.phase !== 'dwell') {\n          this.spawn(p)"),
 ('chase cam follows dead teammates', S, 'p.alive && p.team === me.team', 'p.team === me.team'),
 ('chase cam follows enemies', S, 'p.alive && p.team === me.team && p.id !== me.id', 'p.alive && p.id !== me.id'),
 ('chase cam follows itself', S, ' && p.id !== me.id', ''),
 ('chase pick does not wrap', S, 'mates[((pick % mates.length) + mates.length) % mates.length]', 'mates[Math.min(pick, mates.length - 1)]'),
 ('death cam length 0', S, 'DEATH_CAM_SECONDS = 3', 'DEATH_CAM_SECONDS = 0'),
 ('no history clear / teleport unaffected but timers carry (scope kept)', G, 'g.silenced = old.silenced', 'g.silenced = old.silenced; g.scoped = old.scoped'),
]
fails = 0
for name, f, a, b in M:
    src = f.read_text()
    if a not in src:
        print(f'SKIP (pattern gone) {name}'); fails += 1; continue
    f.write_text(src.replace(a, b, 1))
    try:
        runs = [['@duztech/client', 'test/spectate.test.ts']] if f == S else [['@duztech/sim', 'test/round-flow.test.ts', 'test/game.test.ts', 'test/bot.test.ts'], ['@duztech/server', 'test/room-rounds.test.ts']]
        r = None
        for pkg, *tests in runs:
            r = subprocess.run(['pnpm', '--filter', pkg, 'exec', 'vitest', 'run', *tests], cwd=root, capture_output=True, text=True)
            if r.returncode != 0: break
    finally:
        f.write_text(src)
    killed = r.returncode != 0
    print(('KILLED   ' if killed else 'SURVIVED ') + name)
    fails += 0 if killed else 1
sys.exit(1 if fails else 0)
