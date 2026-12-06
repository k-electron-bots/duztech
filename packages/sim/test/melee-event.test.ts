import { describe, expect, it } from 'vitest'
import { Game, type GameEvent, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.166 [R]: every knife attack carries one sim event, hit or miss, swing or stab. The
// reference broadcasts no per-swing event: CKnife::WeaponAnimation (wpn_knife.cpp:103-117) is
// NOXREF and uncalled, so cs16-client EV_Knife never fires in the real game; what this event
// replicates are the reference's sound/anim outcomes (slash1/2 on a miss only, knife_hit1-4 /
// knife_stab on a player hit, knife_hitwall1 on a world hit). Clients present the swing from it;
// evals observe it. `hit` is what the trace stopped on. Mutations this file is known to go red
// under (demonstrated locally): dropping the miss push, hardcoding stab:false or hit:'none', or
// pushing only on damage.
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
  return { g, a, b }
}
const place = (p: Player, x: number, y: number, z: number) => {
  p.move.pos = [x, y, z]
  p.move.vel = [0, 0, 0]
}
const input = (p: Player, o: { fire?: boolean; scope?: boolean }) => {
  p.input = {
    ...p.input,
    fire: o.fire ?? false,
    firePresses: o.fire ? 1 : 0,
    scope: o.scope ?? false,
  }
}
const melees = (ev: GameEvent[]) => ev.filter((e) => e.t === 'melee')

describe('melee event (one per swing, wpn_knife.cpp:113)', () => {
  it('a swing into air emits { stab: false, hit: none }', () => {
    const { g, a, b } = mk()
    place(b, 0, 0, FLOOR) // far outside the trace and hull reach
    input(a, { fire: true })
    const ev = melees(g.step())
    expect(ev.length).toBe(1)
    expect(ev[0]).toMatchObject({ t: 'melee', id: 1, stab: false, hit: 'none' })
  })

  it('a swing that reaches a player emits hit: player', () => {
    const { g, a, b } = mk()
    place(b, A[0] + 40, A[1], FLOOR)
    input(a, { fire: true })
    const ev = melees(g.step())
    expect(ev.length).toBe(1)
    expect(ev[0]).toMatchObject({ id: 1, stab: false, hit: 'player' })
  })

  it('a swing that stops on the world emits hit: world', () => {
    const { g, a, b } = mk()
    place(b, 0, 0, FLOOR) // far outside the trace and hull reach
    // Duck (eye 30u) and aim straight down: the floor is 30u from the eye, inside the 48u trace.
    for (let i = 0; i < 60; i++) {
      a.input = { ...a.input, cmd: { ...a.input.cmd, duck: true } }
      g.step()
    }
    a.input = {
      ...a.input,
      fire: true,
      firePresses: 1,
      cmd: { ...a.input.cmd, duck: true, pitch: 89 },
    }
    const ev = melees(g.step())
    expect(ev.length).toBe(1)
    expect(ev[0]).toMatchObject({ hit: 'world' })
  })

  it('a stab (attack2 edge) emits stab: true, and held fire emits one event PER refire', () => {
    const { g, a } = mk()
    input(a, { scope: true })
    const ev = melees(g.step())
    expect(ev.length).toBe(1)
    expect(ev[0]).toMatchObject({ stab: true })
    input(a, { scope: false })
    // wait out the stab's 1.0 s lock, then hold fire for 100 ticks: the first swing lands at
    // once and refires on the 35-tick miss cadence (+35/+70) -> exactly 3 events, one per refire.
    for (let i = 0; i < 110; i++) {
      input(a, {})
      g.step()
    }
    let n = 0
    for (let i = 0; i < 100; i++) {
      input(a, { fire: true })
      n += melees(g.step()).length
    }
    expect(n).toBe(3)
  })

  it('the event carries the eye position for positional sound', () => {
    const { g, a } = mk()
    input(a, { fire: true })
    const ev = melees(g.step())
    expect(ev[0]?.t === 'melee' && ev[0].from[0]).toBeCloseTo(A[0], 3)
    expect(ev[0]?.t === 'melee' && ev[0].from[2]).toBeGreaterThan(A[2]) // eye above the feet
  })
})
