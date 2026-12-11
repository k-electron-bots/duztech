import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { decPrimary } from '../src/fire-countdown'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing captured row, field or initialized gun')
  return value
}

function load(name: 'in' | 'out', expected: string) {
  const raw = readFileSync(
    new URL(`./fixtures/oracle/usp-silencer/usp-sil2.${name}.csv`, import.meta.url),
  )
  expect(createHash('sha256').update(raw).digest('hex')).toBe(expected)
  const [header, ...rows] = raw.toString().trimEnd().split(/\r?\n/)
  const keys = required(header).split(',')
  return rows.map((row) =>
    Object.fromEntries(row.split(',').map((v, i) => [required(keys[i]), Number(v)])),
  )
}

it('row 1.18 diagnosis: real Game.step weapon dispatch versus unchanged capture', () => {
  const input = load('in', 'df82b46fada0dd56782aa040906e0fd7146a2e262c57e30302c3347eacdd108a')
  const native = load('out', '5fa1d8f4caeb40d4b82a2ab03c1960b0b84becb565d4c82b8ebbda064975674b')
  const firstNative = native.findIndex(
    (r, i) => i > 300 && required(r.clip) < required(required(native[300]).clip),
  )
  expect(firstNative).toBe(615)
  const game = new Game(loadArena(), 5)
  game.awaitingStart = false
  const player = game.addPlayer(1, 'fixture', 'CT')
  game.step() // Establish one ordinary replica spawn before replay; no victim in capture.
  const gun = required(player.guns[2])
  expect([player.alive, gun.weaponId, gun.ammo]).toEqual([true, 'usp', 12])
  let captureFloatModel = Math.fround(3.13)
  let firstGame: number | null = null
  const trace = []
  const mismatches = []
  const timerMismatches = []
  for (const [row, cmd] of input.slice(0, firstNative + 1).entries()) {
    const r = required(native[row])
    expect([r.row, r.ent, r.wid, cmd.msec, cmd.up]).toEqual([row, 1, 16, 10, 0])
    expect(cmd.sel).toBe(row === 0 ? 10 : 0)
    player.input = {
      ...player.input,
      slot: cmd.sel === 10 ? 2 : 0,
      scope: cmd.btn === 2048,
      fire: cmd.btn === 1,
      cmd: {
        ...player.input.cmd,
        yaw: required(cmd.yaw),
        pitch: required(cmd.pitch),
        seed: required(cmd.seed),
        forward: required(cmd.fwd),
        side: required(cmd.side),
      },
    }
    const nextTick = game.tick + 1
    const before = {
      clip: gun.ammo,
      shots: gun.shotsFired,
      primaryCd: gun.primaryCd,
      deadline: gun.nextFireTick,
      tick: nextTick,
      deadlineOpen: nextTick >= gun.nextFireTick,
      deployUntil: gun.deployUntilTick,
      reloadDone: gun.reloadDoneTick,
      previousFire: player.prevFire,
    }
    const events = game.step()
    const shot = events.some((e) => e.t === 'shot' && e.id === player.id)
    expect(player.alive && player.guns[2] === gun && player.slot === 2).toBe(true)
    if (shot && firstGame === null) firstGame = row
    if (row >= 300 && (gun.ammo !== r.clip || gun.shotsFired !== r.shots))
      mismatches.push({ row, capture: [r.clip, r.shots], game: [gun.ammo, gun.shotsFired] })
    const modeledPre = captureFloatModel
    if (row >= 300) captureFloatModel = Math.fround(captureFloatModel - Math.fround(0.01))
    if ([299, 300, 301, 611, 612, 613, 614, 615].includes(row)) {
      const actualPostThink = Number(decPrimary(gun.primaryCd).toFixed(4))
      if (actualPostThink !== r.nextattack)
        timerMismatches.push({ row, oracle: r.nextattack, game: actualPostThink })
      trace.push({
        row,
        buttons: cmd.btn,
        actualPostThink,
        phase: game.phase,
        before,
        after: {
          clip: gun.ammo,
          shots: gun.shotsFired,
          primaryCd: gun.primaryCd,
          deadline: gun.nextFireTick,
          shot,
          silenced: gun.silenced,
        },
        rawOracle: { btn: r.btn, clip: r.clip, shots: r.shots, nextattack: r.nextattack },
        continuingNoShotFloatModel: { pre: modeledPre, post: captureFloatModel },
      })
    }
  }
  if (process.env.USP_TOGGLE_EVIDENCE === '1' || mismatches.length || timerMismatches.length)
    console.log(JSON.stringify({ trace, firstGame, firstNative, mismatches, timerMismatches }))
  expect({ firstGame, mismatches, timerMismatches }).toEqual({
    firstGame: firstNative,
    mismatches: [],
    timerMismatches: [],
  })
})
