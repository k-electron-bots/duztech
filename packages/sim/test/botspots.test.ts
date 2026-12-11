import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RETREAT_RANGE } from '../src/botreload'
import { loadArena } from '../src/maps/arena'
import type { Vec3 } from '../src/vec'
import { requireValue } from './support/require-value'

// The arena's nav hiding spots (rig export, aim_duztec.nav): data pin and geometric pin against the rig's own
// FindNearbyRetreatSpot log (fixtures/oracle/nav-hiding-spots, retreat-checks.txt). Source function: cs_bot.cpp:875-890.
const dir = new URL('./fixtures/oracle/nav-hiding-spots/', import.meta.url)
const exported = JSON.parse(readFileSync(new URL('nav-hiding-spots.json', dir), 'utf8')) as {
  spots: number
  spots_list: { pos: Vec3 }[]
}
const spots = loadArena().hidingSpots
const key = (p: readonly number[]) => `${p[0]},${p[1]},${p[2]}`

describe('arena hiding spots', () => {
  it('the committed data is byte-identical to what scripts/gen-hiding-spots.mjs writes (staleness fails here)', () => {
    const root = new URL('../../../', import.meta.url).pathname
    expect(() =>
      execFileSync('node', ['scripts/gen-hiding-spots.mjs', '--check'], {
        cwd: root,
        stdio: 'pipe',
      }),
    ).not.toThrow()
  })

  it('the replica list is the committed export, spot for spot (scripts/gen-hiding-spots.mjs)', () => {
    expect(spots.length).toBe(exported.spots)
    expect(spots.map(key)).toEqual(exported.spots_list.map((s) => key(s.pos)))
  })

  it.each([
    ['retreat-checks.txt', 93],
    ['retreat-checks-by-caller.txt', 158],
  ])(
    'every candidate the rig logged in %s is inside the sim pre-filter set (spots within maxRange of the bot), all %i calls',
    (file, n) => {
      const lines = readFileSync(new URL(file, dir), 'utf8')
        .split('\n')
        .filter((l) => l.includes('DUZRSPOT'))
      expect(lines.length).toBe(n)
      let candidates = 0
      let nonzero = 0
      for (const l of lines) {
        const pos = /pos=(\S+)/.exec(l)?.[1]?.split(',').map(Number) as number[]
        const range = Number(/range=(\d+)/.exec(l)?.[1])
        const cand = /cand=(\S*)/.exec(l)?.[1] ?? ''
        const pre = new Set(
          spots
            .filter(
              (s) =>
                Math.hypot(
                  s[0] - requireValue(pos[0], 'pos[0]'),
                  s[1] - requireValue(pos[1], 'pos[1]'),
                  s[2] - requireValue(pos[2], 'pos[2]'),
                ) <= range,
            )
            .map(key),
        )
        const list = cand === '' ? [] : cand.split(';')
        if (list.length > 0) nonzero++
        for (const c of list) {
          candidates++
          const xyz = c.split(',').map(Number)
          // The log prints one decimal; the export keeps .5 steps, so compare numerically.
          expect(
            [...pre].some((k) =>
              k.split(',').every((v, i) => Math.abs(Number(v) - (xyz[i] as number)) < 0.06),
            ),
            `candidate ${c} of ${l.slice(0, 60)} is not in the sim pre-filter set`,
          ).toBe(true)
        }
      }
      expect(candidates).toBeGreaterThan(0)
      expect(nonzero).toBeGreaterThan(10)
    },
  )

  it('the search range is the source 1000u for TryToRetreat and reload-hide', () => {
    expect(RETREAT_RANGE).toBe(1000)
  })
})
