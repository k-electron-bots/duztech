import { describe, expect, it } from 'vitest'
import { KNIFE_HULL_XY, KNIFE_HULL_Z } from '../src/constants'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.166 [R] (wpn_knife.cpp): swing 15 dmg / 48u, stab 65 / 32u, backstab x3, timings 0.35-0.4 s
// swing and 1.0-1.1 s stab, pitch-inclusive trace with a duck-hull fallback, hitgroup+armor pipeline.
const FLOOR = -64
const A: [number, number, number] = [-2350, -416, FLOOR]
const mk = () => {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  g.step()
  a.slot = 3
  a.move.pos = [...A]
  a.move.vel = [0, 0, 0]
  b.armor = 0
  b.helmet = false
  return { g, a, b }
}
const place = (p: Player, x: number, y: number, z: number) => {
  p.move.pos = [x, y, z]
  p.move.vel = [0, 0, 0]
}
const input = (p: Player, yaw: number, pitch: number, fire: boolean, scope = false) => {
  p.input = {
    ...p.input,
    fire,
    firePresses: fire ? 1 : 0,
    scope,
    cmd: { ...p.input.cmd, yaw, pitch },
  }
}
const hits = (ev: GameEvent[]) => ev.filter((e) => e.t === 'hit')
const faceAndSwing = (g: Game, a: Player, yaw = 0, pitch = 0) => {
  input(a, yaw, pitch, true)
  return g.step()
}

describe('melee model (row 1.166)', () => {
  it('swing does 15 damage (the 20 "fast" branch is dead code in the stock build)', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 40, A[1], FLOOR)
    faceAndSwing(g, a)
    expect(b.health).toBe(85)
  })

  it('swing line trace reaches 48 from the eye; the duck-hull fallback extends reach by 16', () => {
    // Calibrated 12-05: from behind, the first box the ray meets at eye height is the (PROVISIONAL)
    // right-arm envelope's rear reach (x -34.88): the line hits while the victim centre is within
    // 48+34.88 = 82.88, the 16u-inflated hull fallback out to 98.88.
    const { g, a, b } = mk()
    place(b, A[0] + 82, A[1], FLOOR)
    faceAndSwing(g, a)
    expect(b.health).toBe(85)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 98, A[1], FLOOR)
    faceAndSwing(g2, a2)
    expect(b2.health).toBe(85)
    const { g: g3, a: a3, b: b3 } = mk()
    place(b3, A[0] + 99, A[1], FLOOR)
    faceAndSwing(g3, a3)
    expect(b3.health).toBe(100)
  })

  it('the trace follows pitch: a swing aimed up at a raised victim hits (old model was horizontal-only)', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 20, A[1], FLOOR + 20)
    const eye = g.eyePos(a)
    const dx = 20
    const dz = b.move.pos[2] + 50 - eye[2]
    faceAndSwing(g, a, 0, (-Math.atan2(dz, dx) * 180) / Math.PI)
    // Aimed at the chest centre from below, the rising ray enters the stomach box first (x1.25).
    expect(b.health).toBe(82) // trunc(15 x 1.25) = 18
  })

  it('stab line trace reaches 32 (shorter than the swing); the duck-hull fallback extends to 32+5.92+16 ~ 54 (calibrated chest face)', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR)
    input(b, 180, 0, false) // facing the attacker: no backstab
    input(a, 0, 0, false)
    g.step() // let the body yaw settle
    input(a, 0, 0, false, true)
    g.step()
    expect(b.health).toBe(35)
    // Fallback reach boundary: the 16u-inflated chest face is within 32 while the centre is at most
    // 32+5.92+16 = 53.92 (calibrated chest envelope, front face x 5.92).
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 53, A[1], FLOOR)
    input(b2, 180, 0, false)
    input(a2, 0, 0, false)
    g2.step()
    input(a2, 0, 0, false, true)
    g2.step()
    expect(b2.health).toBe(35)
    const { g: g3, a: a3, b: b3 } = mk()
    place(b3, A[0] + 54, A[1], FLOOR)
    input(b3, 180, 0, false)
    input(a3, 0, 0, false)
    g3.step()
    input(a3, 0, 0, false, true)
    g3.step()
    expect(b3.health).toBe(100)
  })

  it('backstab x3: stabbing a victim facing the SAME way is 195; facing the attacker is 65', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR)
    b.health = 200 // x3 = 195 leaves 5; x2 = 130 would leave 70, so the multiplier itself is pinned
    input(b, 0, 0, false) // victim faces +x, attacker behind him aiming +x
    input(a, 0, 0, false)
    g.step() // let the victim's body yaw settle, no attack
    input(a, 0, 0, false, true)
    const ev = g.step()
    expect(b.health).toBe(5)
    expect(ev.some((e) => e.t === 'hit' && e.dmg === 195)).toBe(true)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 30, A[1], FLOOR)
    input(b2, 180, 0, false) // facing the attacker
    input(a2, 0, 0, false)
    g2.step()
    input(a2, 0, 0, false, true)
    g2.step()
    expect(b2.health).toBe(35)
  })

  it('backstab dot gate: 30 deg off-axis is a backstab (dot .866 > .80), 45 deg is not (dot .707)', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR)
    input(b, 30, 0, false)
    input(a, 0, 0, false)
    g.step()
    input(a, 0, 0, false, true)
    g.step()
    expect(b.alive).toBe(false)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 30, A[1], FLOOR)
    input(b2, 45, 0, false)
    input(a2, 0, 0, false)
    g2.step()
    input(a2, 0, 0, false, true)
    g2.step()
    expect(b2.health).toBe(35)
  })

  // Row 1.166, rig-verified on retail HLDS (18 runs, Main 12-05): the victim's forward is NOT renormalized.
  // pev->angles pitch is the view pitch / 3, so the effective gate is cos(pitch/3) * cos(yawDiff) > 0.80.
  const stabAt = (victimYaw: number, victimPitch: number) => {
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR)
    b.health = 200
    input(b, victimYaw, victimPitch, false)
    input(a, 0, 0, false)
    g.step()
    input(a, 0, 0, false, true)
    g.step()
    return b.health
  }
  it('backstab gate keeps the victim pitch term: at victim pitch 89 the cone is 22.9 deg, not 36.9', () => {
    expect(stabAt(30, 0)).toBe(5) // level victim: 30 deg is still a backstab (cos 30 = .866)
    expect(stabAt(30, 89)).toBe(135) // pitch 89: .869 * .866 = .753 <= .80, plain 65
    expect(stabAt(34, 89)).toBe(135)
    expect(stabAt(22, 89)).toBe(5) // .869 * cos 22 = .806 > .80: backstab
    expect(stabAt(24, 89)).toBe(135) // .869 * cos 24 = .794: plain
  })

  it('hitgroups apply: a head swing is 60 (15 x 4), a head stab kills (65 x 4 = 260)', () => {
    // Calibrated 12-05: aim from the FRONT. From behind, the provisional right-arm envelope (rear reach
    // -34.88, z to 58.57) shadows head-height rays - open item in docs/hitbox-calibration.md.
    const { g, a, b } = mk()
    place(b, A[0] + 40, A[1], FLOOR)
    input(b, 180, 0, false) // facing the attacker: only the head sits at head height from the front
    input(a, 0, 0, false)
    g.step() // let the body yaw settle
    const eye = g.eyePos(a)
    const dz = b.move.pos[2] + 65 - eye[2] // head box centre
    faceAndSwing(g, a, 0, (-Math.atan2(dz, 40) * 180) / Math.PI)
    expect(b.health).toBe(40)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 30, A[1], FLOOR)
    input(b2, 180, 0, false)
    input(a2, 0, 0, false)
    g2.step()
    const e2 = g2.eyePos(a2)
    const dz2 = b2.move.pos[2] + 65 - e2[2]
    input(a2, 0, (-Math.atan2(dz2, 30) * 180) / Math.PI, false, true)
    g2.step()
    expect(b2.alive).toBe(false)
  })

  it('armor absorbs melee at the knife ratio 0.85 (chest swing: 12 health, 1.125 armor float)', () => {
    const { g, a, b } = mk()
    b.armor = 100
    place(b, A[0] + 40, A[1], FLOOR)
    faceAndSwing(g, a)
    expect(b.health).toBe(88) // trunc(15 x 0.85) = 12
    expect(b.armor).toBeCloseTo(98.875, 9)
  })

  it('timings: swing hit locks the next swing for 40 ticks, a miss for 35', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 40, A[1], FLOOR)
    const t0 = g.tick + 1
    faceAndSwing(g, a)
    const knife = a.guns[3]
    expect(knife?.nextFireTick).toBe(t0 + 40)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 500, A[1], FLOOR) // no victim in range: a miss
    const t1 = g2.tick + 1
    faceAndSwing(g2, a2)
    expect(a2.guns[3]?.nextFireTick).toBe(t1 + 35)
  })

  it('timings: a stab hit locks both attacks for 110 ticks; a swing locks the stab for 50', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR)
    const t0 = g.tick + 1
    input(a, 0, 0, false, true)
    g.step()
    expect(a.guns[3]?.nextFireTick).toBe(t0 + 110)
    expect(a.guns[3]?.nextSecondaryTick).toBe(t0 + 110)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 40, A[1], FLOOR)
    const t1 = g2.tick + 1
    faceAndSwing(g2, a2)
    expect(a2.guns[3]?.nextSecondaryTick).toBe(t1 + 50)
  })

  it('held fire auto-swings on the hit cycle: three swings over 100 ticks (0, 40, 80)', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 40, A[1], FLOOR)
    input(a, 0, 0, true)
    let n = 0
    for (let i = 0; i < 100; i++) n += hits(g.step()).length
    expect(n).toBe(3)
  })

  it('duck-hull fallback: a victim 20u off the ray (past every envelope side extent) is still hit', () => {
    const { g, a, b } = mk()
    // Calibrated 12-05: the plain ray misses (y -20 is past every envelope y extent, legs reach -9.52);
    // the 16u-inflated stomach (y to -22.51) catches the hull trace. At 55u the eye starts outside every
    // inflated box (the start-overlap whiff quirk would otherwise fire).
    place(b, A[0] + 55, A[1] + 20, FLOOR)
    faceAndSwing(g, a)
    expect(b.health).toBe(85)
  })

  // The west wall of the water channel (face at x=-1920): the eye is 28u from it here.
  const CHANNEL: [number, number, number] = [-1892, -600, -250]

  it('a wall hit takes the HIT timings (swing 0.4 s / secondary +0.5 s) and deals no damage', () => {
    const { g, a, b } = mk()
    place(a, ...CHANNEL)
    place(b, A[0] + 500, A[1], FLOOR) // nobody near: the swing meets only the wall
    const t0 = g.tick + 1
    const ev = faceAndSwing(g, a, 180) // facing -x, into the channel wall
    expect(b.health).toBe(100)
    expect(hits(ev)).toEqual([])
    expect(a.guns[3]?.nextFireTick).toBe(t0 + 40)
    expect(a.guns[3]?.nextSecondaryTick).toBe(t0 + 50)
  })

  it('the duck-hull fallback is skipped on a world hit: an off-ray victim beside the wall takes no damage', () => {
    const { g, a, b } = mk()
    place(a, ...CHANNEL)
    place(b, -1894, -580, -250) // 20u off the ray: the plain ray misses him, the inflated box would intersect
    const t0 = g.tick + 1
    const ev = faceAndSwing(g, a, 180)
    expect(b.health).toBe(100)
    expect(hits(ev)).toEqual([])
    expect(a.guns[3]?.nextFireTick).toBe(t0 + 40) // still the hit branch: the wall was hit
  })

  it('a stab wall hit locks both attacks for 110; a stab miss for 100', () => {
    const { g, a, b } = mk()
    place(a, ...CHANNEL)
    place(b, A[0] + 500, A[1], FLOOR)
    const t0 = g.tick + 1
    input(a, 180, 0, false, true)
    g.step()
    expect(a.guns[3]?.nextFireTick).toBe(t0 + 110)
    expect(a.guns[3]?.nextSecondaryTick).toBe(t0 + 110)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 500, A[1], FLOOR)
    const t1 = g2.tick + 1
    input(a2, 0, 0, false, true)
    g2.step()
    expect(a2.guns[3]?.nextFireTick).toBe(t1 + 100)
    expect(a2.guns[3]?.nextSecondaryTick).toBe(t1 + 100)
  })

  it('the duck-hull z extent (18): a ray 17u over the head box connects, ~22u does not', () => {
    // The trace reads the start-of-tick position snapshot, so a victim placed below the floor for
    // one tick is traced where placed (gravity acts after). Calibrated head box top = feet + 68.48,
    // eye = 53: feet at FLOOR - 32 put the head top ~16.5u under the ray - inside the 18u z inflation.
    const { g, a, b } = mk()
    place(b, A[0] + 30, A[1], FLOOR - 32)
    faceAndSwing(g, a)
    expect(b.health).toBe(85) // hull path pays generic x1 (15), never the head hitgroup (60); see the hull-path pins
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 30, A[1], FLOOR - 32)
    faceAndSwing(g2, a2, 0, -10) // ~22u over the head box at the victim: past the 18u z inflation
    expect(b2.health).toBe(100)
  })

  // Row 1.166, retail HLDS hull probe (judge-ruled 12-05).
  it('hull-path hits pay generic x1: swing 15 and stab 65, reported as chest, never head/stomach/legs', () => {
    for (const stab of [false, true]) {
      // ~16.5u over the calibrated head box (top = feet + 68.48): the line misses, the inflated head
      // box catches the hull trace
      const { g, a, b } = mk()
      place(b, A[0] + 30, A[1], FLOOR - 32)
      b.health = 200
      input(b, 180, 0, false) // facing the attacker: no backstab multiplier in the way
      input(a, 0, 0, false)
      g.step()
      let ev: GameEvent[]
      if (stab) {
        input(a, 0, 0, false, true)
        ev = g.step()
      } else ev = faceAndSwing(g, a, 0, 0)
      const h = hits(ev)
      expect(h.length).toBe(1)
      expect(h[0]?.t === 'hit' && h[0].group).toBe('chest')
      expect(b.health).toBe(200 - (stab ? 65 : 15))
    }
  })

  it('PORTED ORIGINAL-ENGINE QUIRK: a hull trace that starts overlapping the victim is a miss (up-aimed close stab whiffs)', () => {
    // Calibrated 12-05: at dx 36 the eye is inside the 16u-inflated right-arm envelope (plain rear reach
    // 34.88 < 36 < 50.88 inflated) but outside every plain box; the line aimed 85 deg up passes over the
    // arm box (z ~66 at the rear plane, above its 58.57 top). The original engine reports frac >= 1.0 for
    // a start-solid hull trace, so the stab does nothing.
    // Do not "repair" this: it is player-experienceable 1.6 behavior (judge 12-05).
    const { g, a, b } = mk()
    place(b, A[0] + 36, A[1], FLOOR)
    input(a, 0, -85, false, true)
    const ev = g.step()
    expect(hits(ev)).toEqual([])
    expect(b.health).toBe(100)
    // control: the same stab from 30u (eye outside the inflated box) aimed so the hull trace catches the
    // head box connects (calibrated head top = feet + 68.48, so the victim drops 32, not 36)
    const { g: g2, a: a2, b: b2 } = mk()
    place(b2, A[0] + 30, A[1], FLOOR - 32)
    input(b2, 180, 0, false)
    input(a2, 0, 0, false)
    g2.step()
    input(a2, 0, 0, false, true)
    g2.step()
    expect(b2.health).toBe(35)
  })

  it('the hull extents are the source VEC_DUCK_HULL half extents', () => {
    expect(KNIFE_HULL_XY).toBe(16)
    expect(KNIFE_HULL_Z).toBe(18)
  })

  it('melee is blocked during freeze (the reference gates firing on IsFreezePeriod)', () => {
    const g = new Game(loadArena(), 5)
    g.awaitingStart = false
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'CT')
    g.startRound()
    g.step()
    a.slot = 3
    a.move.pos = [...A]
    a.move.vel = [0, 0, 0]
    b.armor = 0
    place(b, A[0] + 40, A[1], FLOOR)
    expect(g.tick).toBeLessThan(g.freezeUntilTick)
    faceAndSwing(g, a)
    expect(b.health).toBe(100)
  })
})
