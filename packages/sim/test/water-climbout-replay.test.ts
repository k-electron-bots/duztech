import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadArena } from '../src/maps/arena'
import { newPlayerMove, stepPlayer } from '../src/movement'

// Replay of the rig's water climb-out capture (docs/oracle-water-climbout.md, fixtures oracle/water-climbout): a bot
// teleported to (-1792, -700, origin z -150) in the channel, constant usercmd forward 250 yaw 0, msec 10, aim_duztec.
// Rig origin z = feet + 36. Every row is compared: position, velocity, waterlevel is checked at the arm and exit rows.
const DIR = new URL('./fixtures/oracle/water-climbout/', import.meta.url)
interface Row {
  ox: number
  oz: number
  vx: number
  vz: number
  flags: number
}
function load(name: string): Row[] {
  const lines = readFileSync(new URL(`water-bank-${name}.out.csv`, DIR), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
  return lines.map((l) => {
    const c = l.split(',')
    return {
      ox: +(c[3] as string),
      oz: +(c[5] as string),
      vx: +(c[6] as string),
      vz: +(c[8] as string),
      flags: +(c[13] as string),
    }
  })
}
function replay(pitch: number, jump: boolean) {
  const map = loadArena()
  const m = newPlayerMove([-1792, -700, -150 - 36], 0)
  const out: {
    ox: number
    oz: number
    vx: number
    vz: number
    wj: boolean
    wl: number
    ground: boolean
  }[] = []
  for (let t = 0; t < 400; t++) {
    stepPlayer(
      map.bsp,
      m,
      { forward: 1, side: 0, jump, duck: false, walk: false, yaw: 0, pitch },
      250,
    )
    out.push({
      ox: m.pos[0],
      oz: m.pos[2] + 36,
      vx: m.vel[0],
      vz: m.vel[2],
      wj: m.waterJump > 0,
      wl: m.waterLevel,
      ground: m.onGround,
    })
  }
  return out
}
// [name, pitch, jump, rig waterjump arm row, rig first grounded row]
const EPISODES: [string, number, boolean, number, number][] = [
  ['pitch20', -20, false, 111, 189],
  ['jump', 0, true, 72, 152],
  ['pitch45', -45, false, 119, 193],
]
describe('water climb-out replay against the rig capture (row 1.11, 1.223)', () => {
  for (const [name, pitch, jump, arm, grounded] of EPISODES) {
    const rig = load(name)
    const sim = replay(pitch, jump)
    const armed = (rows: { flags: number }[]) => rows.findIndex((r) => (r.flags & 2048) !== 0)
    it(`${name}: the waterjump arms on rig row ${arm}`, () => {
      expect(armed(rig)).toBe(arm)
      expect(sim.findIndex((r) => r.wj)).toBe(arm)
    })
    it(`${name}: vz holds the 216 plateau for the waterjump rows`, () => {
      const n = rig.slice(arm).findIndex((r) => (r.flags & 2048) === 0)
      expect(n).toBeGreaterThan(15)
      for (let i = arm; i < arm + n; i++)
        expect(Math.abs((sim[i]?.vz as number) - (rig[i]?.vz as number))).toBeLessThanOrEqual(0.05)
    })
    it(`${name}: on the ground at rig row ${grounded}, same place`, () => {
      expect(sim.findIndex((r, i) => i > arm && r.ground)).toBe(grounded)
      expect(
        Math.abs((sim[grounded]?.ox as number) - (rig[grounded]?.ox as number)),
      ).toBeLessThanOrEqual(0.05)
    })
    it(`${name}: position and velocity match every row to 0.05`, () => {
      let worst = 0
      for (let i = 0; i < 200; i++) {
        const s = sim[i]
        const r = rig[i]
        if (!s || !r) continue
        worst = Math.max(
          worst,
          Math.abs(s.ox - r.ox),
          Math.abs(s.oz - r.oz),
          Math.abs(s.vx - r.vx),
          Math.abs(s.vz - r.vz),
        )
      }
      expect(worst).toBeLessThanOrEqual(0.05)
    })
  }
})
