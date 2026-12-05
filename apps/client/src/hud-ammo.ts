// Source: the ammo element hides for no-clip weapons (WEAPON_NOCLIP m_iClip = -1: knife; nades are
// one-per-hand here too) - showing "-1 / -1" would leak the sentinel. [R]
export const ammoText = (me: {
  weapon: string
  ammo: number
  reserve: number
  reloading: boolean
}): string =>
  me.weapon === 'knife'
    ? me.weapon.toUpperCase()
    : `${me.weapon.toUpperCase()}  ${me.reloading ? 'reloading' : me.ammo} / ${me.reserve}`
