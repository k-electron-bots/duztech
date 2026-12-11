import { describe, expect, it } from 'vitest'
import { Game, type GameEvent } from '../src/game'
import { loadArena } from '../src/maps/arena'

// Row 1.50: these replica kill-event fields correspond to the common player-kill fields of
// DeathMsg: killer, victim, weapon token, and headshot bit. These are not wire-identity pins.
// The frags/deaths arithmetic is
// pinned in scoring.test.ts and group-a-source-50.test.ts, the world-death events in
// fall-damage.test.ts, drowning.test.ts, suicide.test.ts and spawn-rules.test.ts (telefrag).
type Dmg = (
  att: unknown,
  victim: unknown,
  health: number,
  armor: number,
  group: string,
  w: string,
  ev: GameEvent[],
) => void
const setup = () => {
  const g = new Game(loadArena(), 5)
  const a = g.addPlayer(1, 'a', 'T')
  const b = g.addPlayer(2, 'b', 'CT')
  const events: GameEvent[] = []
  const kill = (att: typeof a, v: typeof a, group: string, w: string) => {
    events.length = 0
    ;(g as unknown as { damage: Dmg }).damage.call(g, att, v, 1000, 0, group, w, events)
    return events
  }
  return { a, b, kill }
}

describe('kill event payload (row 1.50, DeathMsg shape)', () => {
  it('a body kill: killer, victim, the weapon id, headshot false', () => {
    const { a, b, kill } = setup()
    const ev = kill(a, b, 'chest', 'm4a1')
    const k = ev.find((e) => e.t === 'kill')
    expect(k).toMatchObject({ killer: 1, victim: 2, weapon: 'm4a1', headshot: false })
  })
  it('the killing hit event comes before its kill event', () => {
    const { a, b, kill } = setup()
    const ev = kill(a, b, 'chest', 'm4a1')
    expect(ev.map((e) => e.t).slice(0, 2)).toEqual(['hit', 'kill'])
  })
  it('a head hit sets headshot, exactly group head', () => {
    const { a, b, kill } = setup()
    expect(kill(a, b, 'head', 'm4a1').find((e) => e.t === 'kill')).toMatchObject({ headshot: true })
  })
  it('a stomach hit does not (boundary: only head, not any upper body)', () => {
    const { a, b, kill } = setup()
    expect(kill(a, b, 'stomach', 'm4a1').find((e) => e.t === 'kill')).toMatchObject({
      headshot: false,
    })
  })
  it('the weapon id passes through unchanged (usp, not a generic bullet tag)', () => {
    const { a, b, kill } = setup()
    expect(kill(a, b, 'chest', 'usp').find((e) => e.t === 'kill')).toMatchObject({ weapon: 'usp' })
  })
  it('a team kill keeps the same event shape (the feed shows it; frags are the scoring row)', () => {
    const g = new Game(loadArena(), 5)
    const a = g.addPlayer(1, 'a', 'T')
    const b = g.addPlayer(2, 'b', 'T')
    const events: GameEvent[] = []
    ;(g as unknown as { damage: Dmg }).damage.call(g, a, b, 1000, 0, 'head', 'm4a1', events)
    expect(events.find((e) => e.t === 'kill')).toMatchObject({
      killer: 1,
      victim: 2,
      weapon: 'm4a1',
      headshot: true,
    })
  })
})
