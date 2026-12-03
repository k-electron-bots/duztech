export interface ScoreRow {
  id: number
  name: string
  kills: number
  deaths: number
  bot: boolean
}

/** Frags descending, then deaths ascending, then id (stable). The layout itself is [U] (row 1.68). */
export function sortScoreRows<T extends ScoreRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id)
}

export function scoreRowsHtml(rows: readonly ScoreRow[], myId: number): string {
  return sortScoreRows(rows)
    .map(
      (p) =>
        `<tr style="${p.id === myId ? 'color:#ff6' : ''}"><td>${p.name}${p.bot ? ' (bot)' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`,
    )
    .join('')
}
