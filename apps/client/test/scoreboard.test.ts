import { describe, expect, it } from 'vitest'
import { scoreRowsHtml, sortScoreRows } from '../src/scoreboard'

const p = (id: number, name: string, kills: number, deaths: number, bot = false) => ({
  id,
  name,
  kills,
  deaths,
  bot,
})

describe('scoreboard rows (#57, row 1.68 layout is [U])', () => {
  it('sorts frags descending, then deaths ascending, then id for a stable order', () => {
    const rows = sortScoreRows([
      p(1, 'a', 2, 5),
      p(2, 'b', 5, 1),
      p(3, 'c', 2, 3),
      p(4, 'd', 2, 3),
      p(5, 'e', -1, 0),
    ])
    expect(rows.map((r) => r.id)).toEqual([2, 3, 4, 1, 5])
  })
  it('renders negative frags with their sign', () => {
    const html = scoreRowsHtml([p(1, 'a', -2, 3)], 9)
    expect(html).toContain('<td>-2</td><td>3</td>')
  })
  it('marks my row and bots', () => {
    const html = scoreRowsHtml([p(1, 'a', 1, 0, true), p(9, 'me', 0, 0)], 9)
    expect(html).toContain('a (bot)')
    expect(html).toContain('color:#ff6')
    expect(html.match(/color:#ff6/g)?.length).toBe(1)
  })
})
