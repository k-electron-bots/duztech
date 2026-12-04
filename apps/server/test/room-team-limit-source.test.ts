import { Room } from '@duztech/room'
import type { TeamId } from '@duztech/sim'
import { describe, expect, it } from 'vitest'

// Rows 1.86 / 1.101, source-derived. ReGameDLL_CS multiplay_gamerules.cpp:2165-2188 TeamStacked
// (mp_limitteams = 2, m_iLimitTeams). The expected value is recomputed here from the source
// formula, never read from the replica:
//   newTeam == curTeam                      -> FALSE (allowed)
//   cur is UNASSIGNED/SPECTATOR (new join)  -> (numNew + 1) > (numOther + limit)
//   cur is a real team (switch)             -> (numNew + 1) > (numOther + limit - 1)
const LIMIT = 2
const stacked = (numNew: number, numOther: number, switching: boolean): boolean =>
  numNew + 1 > numOther + (switching ? LIMIT - 1 : LIMIT)

const conn = { send: () => {} } as never

function setup(t: number, ct: number) {
  const room = new Room('SRC', 1)
  let id = 1000
  const add = (team: TeamId, n: number): number[] => {
    const ids: number[] = []
    for (let i = 0; i < n; i++) {
      room.game.addPlayer(id, `${team}${i}`, team)
      ids.push(id++)
    }
    return ids
  }
  return { room, t: add('T', t), ct: add('CT', ct) }
}

describe('1.86/1.101 TeamStacked, exhaustive over counts (source formula)', () => {
  for (const dest of ['T', 'CT'] as TeamId[]) {
    it(`new player joining ${dest}: every count pair below the cap`, () => {
      for (let nd = 0; nd <= 5; nd++) {
        for (let no = 0; no <= 6; no++) {
          const { room } = setup(dest === 'T' ? nd : no, dest === 'CT' ? nd : no)
          const got = room.teamRefusal(1, dest) === 'unbalanced'
          expect(got, `dest ${nd} other ${no}`).toBe(stacked(nd, no, false))
        }
      }
    })
    it(`human switching into ${dest}: every count pair below the cap (mover counted on the old team)`, () => {
      const other: TeamId = dest === 'T' ? 'CT' : 'T'
      for (let nd = 0; nd <= 5; nd++) {
        for (let no = 1; no <= 6; no++) {
          const { room, t, ct } = setup(dest === 'T' ? nd : no, dest === 'CT' ? nd : no)
          const mover = (other === 'T' ? t : ct)[0] as number
          const got = room.teamRefusal(mover, dest) === 'unbalanced'
          expect(got, `dest ${nd} other ${no}`).toBe(stacked(nd, no, true))
        }
      }
    })
  }
  it('a player asking for the team he is already on is never refused', () => {
    const { room, t } = setup(6, 0)
    expect(room.teamRefusal(t[0] as number, 'T')).toBeNull()
  })
  it('a full team with no bot to kick is refused as full (TeamFull), before the stacked test', () => {
    const { room } = setup(6, 6)
    expect(room.teamRefusal(1, 'T')).toBe('full')
  })
})
