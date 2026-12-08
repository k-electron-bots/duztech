// Center-screen fire-mode print (detector-net finding 2). Reference: the Glock's attack2 prints
// center-screen text on the toggle (ClientPrint HUD_PRINTCENTER "#Switch_To_BurstFire" /
// "#Switch_To_SemiAuto", wpn_glock18.cpp:100-110) - the action is never silent about what it did.
// The printed strings are the reference's own, pinned literally from the reference game's English string table:
// Switch_To_BurstFire = "Switched to Burst-Fire mode", Switch_To_SemiAuto = "Switched to semi-automatic".
// The sim flips the burst flag with no event, so the snapshot edge is the only client signal.

export interface ModeView {
  weapon: string
  burst?: boolean
}

/** The print for a fire-mode flip on my held gun, null when nothing changed. A weapon change or
 * a spawn prints nothing: the reference prints only for the toggle action itself. */
export function modePrint(prev: ModeView | undefined, cur: ModeView): string | null {
  if (!prev || prev.weapon !== cur.weapon) return null
  if (!prev.burst && cur.burst) return 'Switched to Burst-Fire mode'
  if (prev.burst && !cur.burst) return 'Switched to semi-automatic'
  return null
}

/** How long the print stays up [U]: reference center prints linger a few seconds. */
export const MODE_PRINT_MS = 2000
