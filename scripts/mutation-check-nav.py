#!/usr/bin/env python3
"""Nav/follower mutation check: each mutation must make the nav tests fail. Usage: python3 scripts/mutation-check-nav.py"""
import os, subprocess, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
N = root / 'packages/sim/src/nav.ts'
B = root / 'packages/sim/src/botnav.ts'
R = root / 'packages/sim/src/botroam.ts'
T = root / 'packages/sim/src/bot.ts'
S = root / 'packages/sim/src/botsense.ts'
A = root / 'packages/sim/src/botattack.ts'
C = root / 'packages/sim/src/botcamp.ts'
D = root / 'packages/sim/src/botdanger.ts'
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
 ('careful-edge arrival radius widened', B, 'careful ? 5 : ARRIVE_XY', 'careful ? 60 : ARRIVE_XY'),
 ('no replan when lost', B, '  if (o.lost) {\n    replan(g, a, m)\n    return { cmd: none, done: false, lost: true }\n  }', '  if (o.lost) {\n    return { cmd: none, done: false, lost: true }\n  }'),
 ('no replan when knocked off the route in z', B, 'if (off > 48) {', 'if (off > 4800) {'),
 ('aim straight at the node instead of the lookahead', B, 'yawTo(ax - m.pos[0], ay - m.pos[1])', 'yawTo(dx, dy)'),
 ('careful edges never walk', B, 'walk: careful && !unstick,', 'walk: false,'),
 ('no slow-down off the line', B, 'forward: slow && !unstick ? 0.3 : 1,', 'forward: 1,'),
 ('unstick hop removed', B, 'jump: unstick && f.idle % 20 === 0,', 'jump: false,'),
 ('arrival ignores node height', B, 'const ARRIVE_Z = 26', 'const ARRIVE_Z = 2000'),
 ('jump launch from any height', B, 'const LAUNCH_Z = 6', 'const LAUNCH_Z = 200'),
 ('failed jump counts as done', B, 'const LAND_XY = 56', 'const LAND_XY = 56000'),
 ('replan: miss limit never reached', B, 'export const MAX_MISSES = 3', 'export const MAX_MISSES = 30000'),
 ('replan: missed jump edges not avoided', B, '(a.misses.get(u * 65536 + v) ?? 0) >= MAX_MISSES', 'false'),
 ('jump landing envelope XY doubled', B, 'const LAND_XY = 56', 'const LAND_XY = 112'),
 ('jump landing envelope Z doubled', B, 'const LAND_Z = 32', 'const LAND_Z = 64'),
 ('replan: no wide fallback off the graph', B, 'if (from < 0) from = g.nearest(m.pos, REPLAN_FAR)', ''),
 ('replan: never retries after no route', B, 'if (++a.retry >= 30) {', 'if (false) {'),
 ('gen: first-touchdown check off', N, 'e) => !e.jump || landsOnFirstTouchdown(map, n.pos, e, (g.nodes[e.to] as NavNode).pos)', 'e) => true'),
 ('gen: landing check too loose', N, '> 44 || Math.abs(land[2] - goal[2]) > 20)', '> 4400 || Math.abs(land[2] - goal[2]) > 2000)'),
 ('gen: landing-speed cap off', N, 'const NAV_MAX_LAND = 420', 'const NAV_MAX_LAND = 4200'),
 ('gen: supported() always true', N, '    if (!tr.startSolid && tr.fraction >= 1) return false\n', ''),
 ('gen: drift limit off', N, 'if (lat > 10) return null', 'if (lat > 1000) return null'),
 ('gen: phase-2 robustness bypassed', N, 'if (!jumpRobust(map, a.pos, yaw, at, dk, b.pos))', 'if (false)'),
 ('gen: phase-1 robustness bypassed', N, 'if (!j || !edgeRobust(map, a.pos, d, len, at, dk, j.pos)) return false', 'if (!j) return false'),
 # Water-check mutants (settle(), the walk loop) were tried and survive: equivalent. A swimming player is never onGround, and every
 # edge and node needs an onGround end state, so the generator output is identical (nav.test.ts also asserts no node is in water).
 ('gen: target-column check off', N, '> 14) continue', '> 4000) continue'),
 ('gen: nodes merge at any height', N, 'pos[2] - p[2]) <= 20) return { id, fresh: false }', 'pos[2] - p[2]) <= 2000) return { id, fresh: false }'),
 ('gen: prune keeps everything', N, 'if (Number.isFinite(fwd[n.id] as number) && seen[n.id])', 'if (true)'),

 ('roam: waypoints include risky nodes', R, 'if (risky.has(n.id)) continue', ''),
 ('roam: no preference for unvisited places', R, 'const fresh = Math.min(1, age / 3600)', 'const fresh = 1'),
 ('roam: only waypoints near the start', R, 'if (!Number.isFinite(c) || c < 250) continue', 'if (!Number.isFinite(c) || c > 600) continue'),
 ('roam: bots never roam', T, 'if (!engaging || bestD > 500) {', 'if (false) {'),
 ('hear: footstep range x10', S, 'export const STEP_RANGE = 1200', 'export const STEP_RANGE = 12000'),
 ('hear: shot range x10', S, 'export const SHOT_RANGE = 2200', 'export const SHOT_RANGE = 22000'),
 ('hear: silenced range x10', S, 'export const SILENCED_RANGE = 500', 'export const SILENCED_RANGE = 5000'),
 ('hear: exact placement (no error)', S, 'export const HEAR_ERROR = 0.12', 'export const HEAR_ERROR = 0'),
 ('hear: huge placement error', S, 'export const HEAR_ERROR = 0.12', 'export const HEAR_ERROR = 1.2'),
 ('hear: teammates heard', S, 'p.team === src.team', 'false'),
 ('hear: dead sources heard', S, '!src || !src.alive', '!src'),
 ('hear: clues never expire', S, 'tick - c.tick <= CLUE_TTL', 'true'),
 ('hear: every fix replaces the old one', S, 'Math.hypot(est[0] - s.heard.pos[0], est[1] - s.heard.pos[1]) < Math.max(160, err * 2)', 'false'),
 ('hunt: heard clues ignored', T, 'else node = nav.nearest(clue.pos, 160)', 'else node = -1'),
 ('hunt: seen enemy hands over to roaming', T, 'if (!engaging || node >= 0) roamCmd', 'if (true) roamCmd'),
 ('hunt: ledge brake off', T, 'if (!m.roam.probe(px, py, p.move.pos[2]))', 'if (false)'),
 ('hunt: commanded-direction floor guard off', T, 'wl > 0.01 &&', 'false && wl > 0.01 &&'),
 ('fire: ignores commanded yaw', T, 'Math.abs(wrap(aimYaw - cmd.yaw))', '0'),
 ('guard: wet(ahead 60) off', T, 'wet(ahead(60)[0], ahead(60)[1], p.move.pos[2])', 'false'),
 # Equivalent, so not listed: dropping wet(ahead(30)) leaves wet(ahead(60)), and the pool is wider than 60u along every bank heading, so water at 30u implies water at 60u.
 ('guard: waterLevel gate off (wet bots frozen too)', T, '(p.move.waterLevel === 0 &&\n          (wet(ahead(30)', '(true &&\n          (wet(ahead(30)'),
 ('guard: momentum brake ignores water', T, '(p.move.waterLevel === 0 && wet(px, py, p.move.pos[2]))', 'false'),
 ('guard: airborne steering allowed', T, 'if (!roamCmd && !p.move.onGround && p.move.waterLevel === 0) cmd =', 'if (false) cmd ='),
 ('guard: jump ring check off', T, 'wet(p.move.pos[0] + Math.cos(ja) * d, p.move.pos[1] + Math.sin(ja) * d, p.move.pos[2])', 'false'),
 # Dropping z-32 alone or z-48 alone survives: each covers the other (equivalent). Both together must be caught.
 ('guard: probes z-32 and z-48 off', N, " ||\n    map.bsp.pointContents(h0, [x, y, z - 32]) === CONTENTS_WATER ||\n    map.bsp.pointContents(h0, [x, y, z - 48]) === CONTENTS_WATER", ''),
 ('attack: dodge range x10', A, 'export const DODGE_MAX_RANGE = 2000', 'export const DODGE_MAX_RANGE = 20000'),
 ('attack: jump held', A, 'jump: a.jump && tick === a.start', 'jump: a.jump'),
 ('attack: crouch-hold while dodging', A, '!a.dodges && rng.next() < (dist', 'rng.next() < (dist'),
 ('attack: state timer 0.1-3 s', A, 'rng.range(0.3, 1)', 'rng.range(0.1, 3)'),
 ('attack: close-in band widened', A, 'dist > WANT_RANGE + RANGE_BAND', 'dist > WANT_RANGE + 400'),
 ('attack: back-off band widened', A, 'dist < WANT_RANGE - RANGE_BAND', 'dist < WANT_RANGE + 100'),
 ('attack: dodge re-rolled each state', A, 'if (tick - a.lastTick > FIGHT_GAP) {', 'if (true) {'),
 ('attack: state may repeat', A, 'a.side = prevSide === 0 ? (rng.next() < 0.5 ? -1 : 1) : -prevSide', 'a.side = rng.next() < 0.5 ? -1 : 1'),
 ('attack: jump any state', A, 'if (a.states === 0 && skill > JUMP_MIN_SKILL', 'if (skill > JUMP_MIN_SKILL'),
 ('attack: jump without skill gate', A, 'skill > JUMP_MIN_SKILL && moving &&', 'moving &&'),
 ('attack: jump while standing', A, 'skill > JUMP_MIN_SKILL && moving &&', 'skill > JUMP_MIN_SKILL &&'),
 ('attack: dodges facing away', A, 'dist <= DODGE_MAX_RANGE && facing', 'dist <= DODGE_MAX_RANGE'),
 ('attack: band for every skill', A, '!a.crouchHold && skill < BAND_SKILL', '!a.crouchHold'),
 ('attack: crouch-hold walks', A, '!a.crouchHold && skill < BAND_SKILL', 'skill < BAND_SKILL'),
 ('attack: crouch-hold hands over to roaming', T, '(bestD > 500 && !atk?.duck)', '(bestD > 500)'),
 ('attack: crouch-hold keeps forward run', T, 'if (bestD < 500 || atk.duck) forward = atk.forward', 'if (bestD < 500) forward = atk.forward'),
 ('hop: allowed while moving', B, 'if (speed > 20) return false', ''),
 ('hop: ring not checked', B, 'return floorRingClear(probe, m.pos)', 'return true'),
 ('hop: ring too small', B, 'export const JUMP_FLOOR_RING = 180', 'export const JUMP_FLOOR_RING = 60'),
 ('hop: ring misses gaps', B, 'for (let d = 30; d <= JUMP_FLOOR_RING; d += 30)', 'for (let d = 90; d <= JUMP_FLOOR_RING; d += 90)'),
 ('hop: no probe means no hop', B, 'if (!probe) return true', 'if (!probe) return false'),
 ('hop: never hops', B, 'f.idle % 25 === 0 && hopSafe(m, speed, probe)', 'f.idle % 25 === 0 && false'),
 ('retreat: pinned never triggers', A, 'const pinned = !a.retreated && ctx.seenFor >= a.pinAfter && a.pinAfter > 0', 'const pinned = false'),
 ('retreat: pinned at once', A, 'ctx.seenFor >= a.pinAfter && a.pinAfter > 0', 'a.pinAfter > 0'),
 ('retreat: coward limit off', A, 'const COWARD_BELOW = 0.5', 'const COWARD_BELOW = 0'),
 ('retreat: repeats within a fight', A, 'a.retreated = true\n', 'a.retreated = false\n'),
 ('retreat: backs away too short', A, 'a.retreatUntil = tick + Math.round(rng.range(3, 15) * TICK_RATE)', 'a.retreatUntil = tick + Math.round(rng.range(0.1, 0.3) * TICK_RATE)'),
 ('ambush: always', A, 'rng.next() < 1 / 3', 'true'),
 ('ambush: never', A, 'rng.next() < 1 / 3', 'rng.next() < 0'),
 ('ambush: too short', A, 'a.ambushUntil = tick + Math.round(rng.range(3, 15) * TICK_RATE)', 'a.ambushUntil = tick + Math.round(rng.range(0.1, 0.3) * TICK_RATE)'),
 ('ambush: hold ignores stuck guard', T, 'const unstick = game.tick < m.unstickUntil && !ambushHold', 'const unstick = game.tick < m.unstickUntil'),
 ('retreat: crouch-hold survives it', A, 'a.duck = a.crouchHold && !retreating', 'a.duck = a.crouchHold'),
 ('death: wasEngaging survives', T, '      dead.wasEngaging = false\n', ''),
 ('death: sight timer survives', T, '      dead.seenSince = -1\n', ''),
 ('death: attack state survives', T, '      dead.attack = newAttack()\n', ''),
 ('death: route survives', T, '      dead.roam.agent = null\n', ''),
 ('death: route target survives', T, '      dead.roam.target = -1\n', ''),
 ('kill: still ambushes after a kill', T, 'm.lastFoe?.alive !== false', 'true'),
 ('kill: never ambushes', T, 'm.lastFoe?.alive !== false', 'false'),
 ('fight: gap never ends it', T, 'game.tick - m.lastEngaged > FIGHT_GAP', 'false'),
 ('fight: any flicker ends it', T, 'game.tick - m.lastEngaged > FIGHT_GAP', 'game.tick - m.lastEngaged > 1'),
 ('fight: pin clock from raw sight', T, 'seenFor: game.tick - m.fightSince,', 'seenFor: game.tick - m.seenSince,'),
 ('camp: fight does not end it', T, "if (engaging && m.camp.state !== 'none') m.camp.state = 'none'", ''),
 # EQUIVALENT (proven): atk is non-null only while engaging, and ambushHold requires !engaging, so atk?.duck is already false whenever ambushHold is true.
 ('camp: hold crouches', T, 'duck: !unstick && !ambushHold && (atk?.duck ?? false)', 'duck: !unstick && (atk?.duck ?? false)'),
 ('camp: hold runs the stuck-hop', T, 'const unstick = game.tick < m.unstickUntil && !ambushHold', 'const unstick = game.tick < m.unstickUntil'),
 ('camp: safe time off', T, 'const safe = !engaging && game.tick < game.freezeUntilTick + safeTimeTicks()', 'const safe = false'),
 ('camp: never walks to the spot', T, "if (node < 0 && m.camp.state === 'go') node = m.camp.node", ''),
 ('sight: hidden enemy is targetable', T, 'return best && seen ? best : null', 'return best ? best : null'),
 ('hop: walked-edge hop ignores speed and floor', B, "jump: unstick && f.idle % 20 === 0 && hopSafe(m, speed, probe)", "jump: unstick && f.idle % 20 === 0"),
 ('launch: runs after a hit', B, 'if (f.jt === 0 && Math.hypot(m.vel[0], m.vel[1]) > LAUNCH_SPEED) {', 'if (false) {'),
 ('launch: guard on any tick', B, 'if (f.jt === 0 && Math.hypot', 'if (f.jt >= 0 && Math.hypot'),
 ('air: knock never detected', B, 'f.knocked = true\n', 'f.knocked = false\n'),
 ('air: knock threshold off by a run', B, 'export const KNOCK_DV = 60', 'export const KNOCK_DV = 5'),
 ('air: correction without a knock', B, 'air && f.knocked ? airCorrection', 'air ? airCorrection'),
 ('air: never corrects', B, 'air && f.knocked ? airCorrection', 'false ? airCorrection'),
 ('air: never brakes', B, 'forward: overAlong > AIR_OVERSHOOT ? -1 : 1', 'forward: 1'),
 ('air: brake margin loose', B, 'export const AIR_OVERSHOOT = 3', 'export const AIR_OVERSHOOT = 400'),
 ('air: brake margin old 10', B, 'export const AIR_OVERSHOOT = 3', 'export const AIR_OVERSHOOT = 10'),
 ('air: strafe sign flipped', B, '(overLat > 0 ? 1 : -1)', '(overLat > 0 ? -1 : 1)'),
 ('air: no strafe', B, 'side: Math.abs(overLat) > AIR_OVERSHOOT', 'side: Math.abs(overLat) > 1e9'),
 # EQUIVALENT (proven): without the guard a negative discriminant makes T NaN, every comparison with NaN is false, so the result is still (1, 0).
 ('air: unreachable height not guarded', B, 'if (disc < 0) return { forward: 1, side: 0 }', ''),
 ('air: lateral axis mirrored', B, 'const lateral = -m.vel[0] * uy + m.vel[1] * ux', 'const lateral = m.vel[0] * uy - m.vel[1] * ux'),
 ('midjump: roam retargets in flight', R, 'const midJump = mem.agent !== null && mem.agent.f.jt >= 0', 'const midJump = false'),
 ('midjump: combat takes over in flight', T, 'const midJump = m.roam.agent !== null && m.roam.agent.f.jt >= 0', 'const midJump = false'),
 ('ring: only four directions', T, 'for (let k = 0; k < 8; k++) {', 'for (let k = 0; k < 8; k += 2) {'),
 ('hop: ring needs floor to 240u', B, 'export const JUMP_FLOOR_RING = 180', 'export const JUMP_FLOOR_RING = 240'),
 ('ring: water to 120u only', T, 'for (let d = 60; d <= 240; d += 60)', 'for (let d = 60; d <= 120; d += 60)'),
 ('ring: water ignored', T, 'if (wet(pos[0] + c * d, pos[1] + s * d, pos[2])) return false', ''),
 ('ring: floor ring ignored', T, 'if (!floorRingClear(floor, pos)) return false', ''),
 ('ring: dodge jump not gated', T, 'if (cmd.jump && !jumpRingClear(m.roam.probe, wet, p.move.pos)) cmd = { ...cmd, jump: false }', ''),
 ('danger: penalty never applied', D, 'k * dv', 'k * 0'),
 ('danger: aggression ignored', D, 'const k = (1 - 0.95 * aggression) * 100', 'const k = 100'),
 ('danger: cost uses the node left, not entered', D, 'const dv = dm.v[v] as number', 'const dv = dm.v[u] as number'),
 ('danger: never decays', D, 'const drop = (DANGER_DECAY_PER_SECOND * elapsed) / TICK_RATE', 'const drop = 0'),
 ('danger: decay twice as fast', D, 'export const DANGER_DECAY_PER_SECOND = 1 / 120', 'export const DANGER_DECAY_PER_SECOND = 1 / 60'),
 ('danger: decay can go negative', D, 'Math.max(0, (dm.v[i] as number) - drop)', '(dm.v[i] as number) - drop'),
 ('danger: death area not raised', D, 'dm.v[start] = (dm.v[start] as number) + DANGER_RISE', ''),
 ('danger: neighbours get the amount, not scaled by distance', D, '(DANGER_RISE * d) / DANGER_RADIUS', 'DANGER_RISE'),
 ('danger: nearer is more (inverted scale)', D, '(DANGER_RISE * d) / DANGER_RADIUS', '(DANGER_RISE * (DANGER_RADIUS - d)) / DANGER_RADIUS'),
 ('danger: radius 250', D, 'export const DANGER_RADIUS = 500', 'export const DANGER_RADIUS = 250'),
 ('danger: search ignores the radius', D, 'if (d > DANGER_RADIUS) continue', ''),
 ('danger: search does not go through other floors', D, '      queue.push(e.to)\n      if (Math.abs', '      if (Math.abs(n.pos[2] - pos[2]) > DANGER_FLOOR_DZ) continue\n      queue.push(e.to)\n      if (Math.abs'),
 ('danger: other floors raised', D, 'if (Math.abs(n.pos[2] - pos[2]) > DANGER_FLOOR_DZ) continue\n      dm.v', 'dm.v'),
 ('danger: capped at 1', D, 'dm.v[e.to] = (dm.v[e.to] as number) + (DANGER_RISE * d) / DANGER_RADIUS', 'dm.v[e.to] = Math.min(1, (dm.v[e.to] as number) + (DANGER_RISE * d) / DANGER_RADIUS)'),
 ('danger: cost cache ignores aggression', D, 'dm.cache && dm.cache.aggression === aggression', 'dm.cache'),
 ('danger: human deaths count too', S, 'if (v?.bot) addDeath(', 'if (v) addDeath('),
 ('danger: death fed to the wrong team', S, 'dangerFor(game, v.team)', "dangerFor(game, v.team === 'T' ? 'CT' : 'T')"),
 ('danger: deaths not fed', S, 'if (v?.bot) addDeath(', 'if (false) addDeath('),
 ('danger: bot passes no penalty', T, 'dangerCost(dangerFor(game, p.team), nav, AGGRESSION, game.tick),', 'undefined,'),
 ('danger: roam goal route ignores it', R, 'newAgent(g, m, goalNode, extra)', 'newAgent(g, m, goalNode)'),
 ('danger: roam waypoint route ignores it', R, 'newAgent(g, m, t, extra)', 'newAgent(g, m, t)'),
 ('danger: waypoint choice ignores it', R, 'g.costsFrom(from, extra)', 'g.costsFrom(from)'),
 ('danger: router ignores extra', N, 'const nd = d + e.cost + (extra ? extra(u, e.to) : 0)', 'const nd = d + e.cost'),
 ('danger: replan ignores it', B, 'g.path(from, a.goal, avoid, a.extra)', 'g.path(from, a.goal, avoid)'),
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
        tests = ['test/nav-gen.test.ts'] if gen else ['test/botdanger.test.ts'] if name.startswith('danger:') else ['test/botnav-unit.test.ts', 'test/bot.test.ts'] if name.startswith(('hop:', 'ring:')) else ['test/nav.test.ts', 'test/botnav-unit.test.ts', 'test/botroam.test.ts', 'test/botroam-contact.test.ts', 'test/botsense.test.ts', 'test/bot.test.ts', 'test/botattack.test.ts', 'test/botcamp.test.ts', 'test/botdanger.test.ts']
        r = subprocess.run(['pnpm', '--filter', '@duztech/sim', 'exec', 'vitest', 'run', *tests], cwd=root, capture_output=True, text=True, env=env)
    finally:
        f.write_text(src)
    killed = r.returncode != 0
    print(('KILLED   ' if killed else 'SURVIVED ') + name)
    fails += 0 if killed else 1
sys.exit(1 if fails else 0)
