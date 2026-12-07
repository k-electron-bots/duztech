import { describe, expect, it } from 'vitest'
import { frameTime, spawnCadence, stepCadence, throttledMsec } from '../src/botcadence'

describe('ThrottledMsec (bot.cpp:351-363)', () => {
  it('truncates the float32 time difference times 1000', () => {
    expect(throttledMsec(frameTime(14), frameTime(10))).toBe(40)
    expect(throttledMsec(frameTime(15), frameTime(10))).toBe(50)
  })
  it('keeps the float32 truncation (ticks 9 to 13 give 39, not the rounded 40)', () => {
    expect(throttledMsec(frameTime(13), frameTime(9))).toBe(39)
  })
  it('clamps at 255', () => {
    expect(throttledMsec(frameTime(100), frameTime(10))).toBe(255)
  })
})

import { botThink } from '../src/bot'
import { noticeAlways } from '../src/botnoticable'
import { Game, type Player } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { Rng } from '../src/rng'

// A stock bot moves one chunk per Upkeep, as long as the time since its previous command (bot.cpp:65-80, :257-287, :351-363).
noticeAlways()
const prof = { skill: 0.5, aggression: 1, reactionTime: 0.2, attackDelay: 0, legacy: false }
function run(n: number, seed = 5) {
  const g = new Game(loadArena(), seed)
  g.awaitingStart = false
  g.addPlayer(1, 'a', 'T', true)
  g.addPlayer(2, 'b', 'CT', false)
  g.step()
  g.freezeUntilTick = -4000
  g.phase = 'live'
  const a = g.players.get(1) as Player
  const h = g.players.get(2) as Player
  const rng = new Rng(3)
  const start = g.tick
  const rows: {
    tick: number
    moved: boolean
    hold: boolean
    dt: number | undefined
    humanMoved: boolean
  }[] = []
  let prev = [...a.move.pos]
  let hprev = [...h.move.pos]
  for (let i = 0; i < n; i++) {
    h.input = { ...h.input, cmd: { ...h.input.cmd, forward: 1 } }
    botThink(g, a, rng, prof)
    const hold = !!a.input.hold
    const dt = a.input.dt
    g.step()
    const moved = a.move.pos.some((v, k) => v !== prev[k])
    const humanMoved = h.move.pos.some((v, k) => v !== hprev[k])
    prev = [...a.move.pos]
    hprev = [...h.move.pos]
    rows.push({ tick: g.tick, moved, hold, dt, humanMoved })
  }
  return { rows, start, a, h }
}
describe('bot command msec', () => {
  it('step sounds: a player running in 40 ms commands emits the stock count (PM_ReduceTimers drains by cmd.msec), not a quarter of it', () => {
    const steps = (chunked: boolean) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const p = g.addPlayer(1, 'a', 'T', false)
      g.step()
      g.freezeUntilTick = -4000
      g.phase = 'live'
      p.move.pos = [-2300, -416, -64]
      p.move.onGround = true
      let n = 0
      for (let i = 0; i < 1000; i++) {
        // a hold frame on every tick but each fourth, as a stock bot runs one command per Upkeep; x walks back and forth along the floor
        const run = !chunked || i % 4 === 0
        p.input = {
          ...p.input,
          cmd: {
            ...p.input.cmd,
            forward: 1,
            side: 0,
            yaw: Math.floor(i / 100) % 2 === 0 ? 0 : 180,
            jump: false,
            duck: false,
          },
          hold: !run,
          dt: chunked ? (run ? 0.04 : 0) : undefined,
        }
        for (const e of g.step()) if (e.t === 'step' && e.id === 1) n++
      }
      return n
    }
    const continuous = steps(false)
    const chunked = steps(true)
    expect(continuous).toBeGreaterThan(15)
    expect(Math.abs(chunked - continuous)).toBeLessThanOrEqual(2)
  })
  it('Game steps a command by its dt: 40 ms at 250 u/s moves 10 u, the default tick 2.5 u', () => {
    const dist = (dt: number | undefined) => {
      const g = new Game(loadArena(), 5)
      g.awaitingStart = false
      const p = g.addPlayer(1, 'a', 'T', false)
      g.step()
      g.freezeUntilTick = -4000
      g.phase = 'live'
      p.move.pos = [-2300, -416, -64]
      p.move.vel = [250, 0, 0]
      p.move.onGround = true
      p.input = {
        ...p.input,
        cmd: { ...p.input.cmd, forward: 1, side: 0, yaw: 0, jump: false, duck: false },
        dt,
      }
      const x0 = p.move.pos[0]
      g.step()
      return p.move.pos[0] - x0
    }
    expect(dist(0.04)).toBeCloseTo(10, 0)
    expect(dist(undefined)).toBeCloseTo(2.5, 0)
  })
  it('moves only on Upkeep frames and steps by the throttled msec', () => {
    const { rows } = run(600)
    const holds = rows.filter((r) => r.hold)
    const runs = rows.filter((r) => !r.hold)
    expect(holds.length).toBeGreaterThan(300)
    expect(holds.every((r) => !r.moved && r.dt === 0)).toBe(true)
    expect(runs.every((r) => r.dt !== undefined && r.dt >= 0.039 && r.dt <= 0.051)).toBe(true)
    // the Upkeep frames are exactly the cadence's (spawn stamps at the first alive frame)
    const first = (rows[0] as { tick: number }).tick - 1
    const c = spawnCadence(frameTime(first))
    const want: number[] = []
    for (let i = 0; i < rows.length; i++)
      if (stepCadence(c, frameTime(first + i)).upkeep) want.push(first + i + 1)
    expect(runs.map((r) => r.tick)).toEqual(want)
  })
  it('report: msec distribution and sum(msec)/elapsed over a long run', () => {
    const { rows } = run(6000)
    const ups = rows.filter((r) => !r.hold)
    const share = new Map<number, number>()
    let sum = 0
    for (const r of ups) {
      const ms = Math.round((r.dt as number) * 1000)
      share.set(ms, (share.get(ms) ?? 0) + 1)
      sum += ms
    }
    const elapsed = 6000 * 10
    console.log(
      'MSECDIST',
      JSON.stringify([...share].sort((x, y) => x[0] - y[0])),
      'sum/elapsed',
      (sum / elapsed).toFixed(4),
    )
    expect(sum / elapsed).toBeGreaterThanOrEqual(0.98)
    expect(sum / elapsed).toBeLessThanOrEqual(1)
  })
  it('human stepping is untouched: a human-only run hashes the same as before the change', () => {
    // Pinned from main before this change (same script, same seed): human input never carries hold or dt.
    const g = new Game(loadArena(), 9)
    g.awaitingStart = false
    g.addPlayer(1, 'a', 'T', false)
    g.addPlayer(2, 'b', 'CT', false)
    g.step()
    g.freezeUntilTick = -4000
    g.phase = 'live'
    const a = g.players.get(1) as Player
    let h = 0
    for (let i = 0; i < 3000; i++) {
      a.input = {
        ...a.input,
        cmd: {
          ...a.input.cmd,
          forward: 1,
          side: i % 200 < 100 ? 1 : -1,
          yaw: (i * 3) % 360,
          jump: i % 70 === 0,
          duck: i % 90 < 10,
        },
      }
      g.step()
      for (const v of [...a.move.pos, ...a.move.vel]) h = (h * 31 + Math.round(v * 1000)) | 0
    }
    expect(h).toBe(-895942870)
  })
  it('human stepping is untouched: a human moves on every tick', () => {
    const { rows } = run(100)
    expect(rows.slice(5).every((r) => r.humanMoved)).toBe(true)
  })
})
