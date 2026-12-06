/** Host bot setup (spec 007): one team max size 1..6 for both teams, a fill-with-bots toggle, and a difficulty 0..3. Shapes the 'bots' message from the page controls. */
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const
export const DEFAULT_TEAM_MAX = 6
export const DEFAULT_FILL_BOTS = true
export const DEFAULT_BOT_LEVEL = 1

const clamp = (n: number, lo: number, hi: number, dflt: number): number =>
  Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.trunc(n))) : dflt

export interface BotsMsg {
  t: 'bots'
  max: number
  fill: boolean
  difficulty: number
  autobalance: boolean
}

export function botsMsg(
  max: unknown,
  fill: unknown,
  difficulty: unknown,
  autobalance: unknown = true, // [R mp_autoteambalance: the source default is on]
): BotsMsg {
  const msg = {
    t: 'bots' as const,
    max: clamp(Number(max), 1, 6, DEFAULT_TEAM_MAX),
    fill: fill !== false,
    difficulty: clamp(Number(difficulty), 0, 3, DEFAULT_BOT_LEVEL),
  }
  // Auto balance only means something with bots in the room [U], so it is never sent on without them.
  return { ...msg, autobalance: autobalance === true && msg.fill }
}

/** Initial values from the page query: ?max=1..6, ?bots=N (legacy alias; 0 turns the fill off), ?fill=0, ?level=0..3. */
export function botsFromQuery(q: URLSearchParams): BotsMsg {
  const raw = q.has('max') ? q.get('max') : q.has('bots') ? q.get('bots') : null
  const max =
    raw === null || raw === '0' ? DEFAULT_TEAM_MAX : clamp(Number(raw), 1, 6, DEFAULT_TEAM_MAX)
  const fill = !(raw === '0' || q.get('fill') === '0')
  return botsMsg(max, fill, q.has('level') ? q.get('level') : DEFAULT_BOT_LEVEL)
}

/** The auto balance checkbox when the fill toggles: off while the fill is off, the user's own choice restored when the fill comes back on. */
export const autobalForFill = (filling: boolean, choice: boolean): boolean => filling && choice

/** The select options HTML for a 1..6 team max size. */
export const maxOptions = (selected: number): string =>
  [1, 2, 3, 4, 5, 6]
    .map((n) => `<option${n === selected ? ' selected' : ''}>${n}</option>`)
    .join('')
export const levelOptions = (selected: number): string =>
  BOT_LEVELS.map(
    (l, i) => `<option value="${i}"${i === selected ? ' selected' : ''}>${l}</option>`,
  ).join('')
