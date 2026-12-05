/**
 * Choose Appearance menu data (HandleMenu_ChooseAppearance, client.cpp:1656-1790). Four models per team in 1.6:
 * T: terror, leet, arctic, guerilla. CT: urban, gsg9, sas, gign. Slot 5 on the menu is Auto-select: any slot
 * outside 1..4 is a random pick made by the server. Which model you wear is cosmetic, no sim rule reads it.
 *
 * The blocky colors are our own art: [U], not measured from the reference models. They keep each team's
 * red/blue read so friend and foe still separate at a glance.
 */
export type Team = 'T' | 'CT'

export interface Look {
  /** Model id from the source switch (m_iModelName). */
  model: string
  /** Menu label [R]: the stock menu names from memory, not read from this repo's sources. */
  label: string
  body: number
  legs: number
  head: number
}

export const LOOKS: Record<Team, Look[]> = {
  T: [
    { model: 'terror', label: 'Phoenix Connexion', body: 0xc9503a, legs: 0x8a3325, head: 0xe0b890 },
    { model: 'leet', label: 'L337 Krew', body: 0xb8402e, legs: 0x4a2a22, head: 0xc89a72 },
    { model: 'arctic', label: 'Arctic Avengers', body: 0xd8704f, legs: 0xcfc6bd, head: 0xe8c6a4 },
    {
      model: 'guerilla',
      label: 'Guerilla Warfare',
      body: 0xa8452f,
      legs: 0x5a5a2e,
      head: 0xb98a62,
    },
  ],
  CT: [
    { model: 'urban', label: 'Seal Team 6', body: 0x3a6fc9, legs: 0x274a8a, head: 0xe0b890 },
    { model: 'gsg9', label: 'GSG-9', body: 0x2f5fb0, legs: 0x2a3a52, head: 0xe8c6a4 },
    { model: 'sas', label: 'SAS', body: 0x4a7ad6, legs: 0x1f2a4a, head: 0xc89a72 },
    { model: 'gign', label: 'GIGN', body: 0x3568bd, legs: 0x3a4a6a, head: 0xb98a62 },
  ],
}

/** Look for a snapshot appearance slot; 0 (not chosen yet) and out-of-range fall back to slot 1, the source default model. */
export function lookFor(team: Team, slot: number | undefined): Look {
  const list = LOOKS[team]
  const i = slot !== undefined && slot >= 1 && slot <= list.length ? slot - 1 : 0
  return list[i] as Look
}

/** Menu key to a joinclass slot: digits 1..4 pick, 5 is Auto-select (sent as 0, outside 1..4). Null for any other key. */
export function appearanceKey(code: string): number | null {
  const m = /^(?:Digit|Numpad)([1-5])$/.exec(code)
  if (!m) return null
  const n = Number(m[1])
  return n === 5 ? 0 : n
}
