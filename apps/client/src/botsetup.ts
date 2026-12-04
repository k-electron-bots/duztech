/** Host bot setup (spec 007): bots per side 0..5 and a difficulty 0..3. Shapes the 'bots' message from the page controls. */
export const BOT_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert'] as const
export const DEFAULT_BOTS_PER_SIDE = 5
export const DEFAULT_BOT_LEVEL = 1

const clamp = (n: number, lo: number, hi: number, dflt: number): number =>
  Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.trunc(n))) : dflt

export interface BotsMsg {
  t: 'bots'
  T: number
  CT: number
  difficulty: number
  autobalance: boolean
}

export function botsMsg(
  t: unknown,
  ct: unknown,
  difficulty: unknown,
  autobalance: unknown = false,
): BotsMsg {
  const msg = {
    t: 'bots' as const,
    T: clamp(Number(t), 0, 5, DEFAULT_BOTS_PER_SIDE),
    CT: clamp(Number(ct), 0, 5, DEFAULT_BOTS_PER_SIDE),
    difficulty: clamp(Number(difficulty), 0, 3, DEFAULT_BOT_LEVEL),
  }
  // Auto balance only means something with bots in the room [U], so it is never sent on without them.
  return { ...msg, autobalance: autobalance === true && msg.T + msg.CT > 0 }
}

/** Initial values from the page query: ?bots=N (both sides), ?botsT, ?botsCT, ?level=0..3. */
export function botsFromQuery(q: URLSearchParams): BotsMsg {
  const both = q.has('bots') ? q.get('bots') : DEFAULT_BOTS_PER_SIDE
  return botsMsg(
    q.has('botsT') ? q.get('botsT') : both,
    q.has('botsCT') ? q.get('botsCT') : both,
    q.has('level') ? q.get('level') : DEFAULT_BOT_LEVEL,
  )
}

/** The select options HTML for a 0..5 count. */
export const countOptions = (selected: number): string =>
  [0, 1, 2, 3, 4, 5]
    .map((n) => `<option${n === selected ? ' selected' : ''}>${n}</option>`)
    .join('')
export const levelOptions = (selected: number): string =>
  BOT_LEVELS.map(
    (l, i) => `<option value="${i}"${i === selected ? ' selected' : ''}>${l}</option>`,
  ).join('')
