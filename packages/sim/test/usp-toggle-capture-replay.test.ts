import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decPrimary } from '../src/fire-countdown'
import { deployGun, newGun, secondaryAttack, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'

// Row 1.18, #514 (e49371fb). The native row records post-command state and one
// PostThink-end decrement, not a second command or an offset to fit a shot.
// This replays the weapon-loop inputs, not native movement, hit/aim, HUD bits or audio.
function csv(name: 'in' | 'out', digest: string) {
  const raw = readFileSync(new URL(`./fixtures/oracle/usp-silencer/usp-sil2.${name}.csv`, import.meta.url))
  expect(createHash('sha256').update(raw).digest('hex')).toBe(digest)
  const [head, ...body] = raw.toString('utf8').trimEnd().split(/\r?\n/)
  const keys = head!.split(',')
  return body.map((line) => {
    const values = line.split(',').map(Number)
    expect(values.length).toBe(keys.length)
    expect(values.every(Number.isFinite)).toBe(true)
    return Object.fromEntries(keys.map((key, index) => [key, values[index]!]))
  })
}

it('row 1.18: replays the captured USP toggle and first restored legal shot with exact control rows', () => {
  const cmds = csv('in', 'df82b46fada0dd56782aa040906e0fd7146a2e262c57e30302c3347eacdd108a')
  const native = csv('out', '5fa1d8f4caeb40d4b82a2ab03c1960b0b84becb565d4c82b8ebbda064975674b')
  expect(cmds.length).toBe(native.length)
  for (const [row, cmd] of cmds.entries()) {
    const r = native[row]!
    expect([r.row, r.ent, r.wid, cmd.msec, cmd.fwd, cmd.side, cmd.up, cmd.pitch, cmd.yaw]).toEqual([
      row, 1, 16, 10, 0, 0, 0, 0, 0,
    ])
    expect(cmd.sel).toBe(row === 0 ? 10 : 0)
    expect(cmd.btn).toBe(row < 300 ? 0 : row === 300 ? 2048 : row % 2)
  }
  const end = native.findIndex((r, i) => i > 300 && r.clip! < native[300]!.clip!)
  expect(end).toBe(615)
  const g = newGun('usp')
  const rng = new Rng(1) // Only timing/clip are compared, not spread rays or RNG.
  let held = false
  let firstShot: number | null = null
  const differences: { row: number; field: string; oracle: number; replica: number }[] = []
  function compare(row: number, field: string, oracle: number, replica: number) {
    if (oracle !== replica) differences.push({ row, field, oracle, replica })
  }
  for (const [row, cmd] of cmds.slice(0, end + 1).entries()) {
    const r = native[row]!
    if (cmd.sel === 10) deployGun(g, row)
    const fire = cmd.btn === 1
    const alternate = cmd.btn === 2048
    tickGun(g, row, row / 100, fire || alternate)
    if (alternate) secondaryAttack(g, row)
    const shot = tryFire(g, {
      tick: row, time: row / 100, yaw: cmd.yaw!, pitch: cmd.pitch!, seed: cmd.seed!,
      speed2d: 0, onGround: true, ducked: false, trigger: fire, triggerEdge: fire && !held, rng,
    })
    held = fire
    if (shot && firstShot === null) firstShot = row
    compare(row, 'clip', r.clip!, g.ammo)
    compare(row, 'shots', r.shots!, g.shotsFired)
    // Before and immediately after the gate, map the integer toggle deadline
    // to the same sample coordinate as the CSV. Sample the post-shot float
    // countdown when a shot actually occurs in the replica. Do not seed either
    // timer, clip, or held state from observed outputs.
    if ([299, 300, 301, 611, 612, 613, 614, 615].includes(row)) {
      const observed = row >= 300 && firstShot === null ? (g.nextFireTick - row - 1) / 100 : decPrimary(g.primaryCd)
      compare(row, 'nextattack@postthink', r.nextattack!, Number(observed.toFixed(4)))
    }
  }
  expect({ firstShot, differences }, 'strict #514 capture comparison, no tolerance').toEqual({
    firstShot: end, differences: [],
  })
})
