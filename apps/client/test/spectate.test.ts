import type { PlayerSnap } from '@duztech/protocol'
import { describe, expect, it } from 'vitest'
import { DEATH_CAM_SECONDS, chaseTarget, spectateMode } from '../src/spectate'

const P = (id: number, team: 'T' | 'CT', alive: boolean): PlayerSnap =>
  ({ id, team, alive, name: `p${id}`, bot: false }) as PlayerSnap

describe('spectate: death cam then chase cam', () => {
  it('shows the death cam for DEATH_CAM_SECONDS, then the chase cam', () => {
    expect(spectateMode(0)).toBe('deathcam')
    expect(spectateMode(DEATH_CAM_SECONDS - 0.01)).toBe('deathcam')
    expect(spectateMode(DEATH_CAM_SECONDS)).toBe('chase')
  })

  it('follows living teammates only: not dead teammates, enemies or itself', () => {
    const me = P(1, 'T', false)
    const players = [me, P(2, 'T', false), P(3, 'CT', true), P(4, 'T', true), P(5, 'T', false)]
    expect(chaseTarget(players, me, 0)?.id).toBe(4)
    expect(chaseTarget(players, me, 7)?.id).toBe(4) // the only candidate, any pick
  })

  it('has no target when no teammate is alive (client falls back to the death cam spot)', () => {
    const me = P(1, 'T', false)
    expect(chaseTarget([me, P(2, 'T', false), P(3, 'CT', true)], me, 0)).toBeUndefined()
    expect(chaseTarget([me], me, 0)).toBeUndefined()
  })

  it('cycles in id order on each fire press and wraps around, including negative picks', () => {
    const me = P(9, 'CT', false)
    const players = [P(5, 'CT', true), me, P(2, 'CT', true), P(7, 'CT', true)]
    const ids = [0, 1, 2, 3, 4].map((k) => chaseTarget(players, me, k)?.id)
    expect(ids).toEqual([2, 5, 7, 2, 5])
    expect(chaseTarget(players, me, -1)?.id).toBe(7)
  })

  it('drops a teammate who dies and moves on to the next living one', () => {
    const me = P(1, 'T', false)
    const before = [me, P(2, 'T', true), P(3, 'T', true)]
    expect(chaseTarget(before, me, 0)?.id).toBe(2)
    const after = [me, P(2, 'T', false), P(3, 'T', true)]
    expect(chaseTarget(after, me, 0)?.id).toBe(3)
  })

  it('never follows itself, even if its own snapshot still reads alive for a frame', () => {
    const me = P(1, 'T', true)
    expect(chaseTarget([me, P(2, 'T', true)], me, 0)?.id).toBe(2)
    expect(chaseTarget([me], me, 0)).toBeUndefined()
  })
})
