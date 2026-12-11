import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { Game } from '../src/game'
import { newGun } from '../src/gun'
import { loadArena } from '../src/maps/arena'
import { duelEnv, replayCell } from './support/diffloop'
import { parseCsv } from './support/divergence'
import { parseIn } from './support/duel'
import { isQuarantined, type ResyncEvent } from './support/resync'
import { parsePoseRows } from './support/resync-pose'
import { stage1PoseAdapter } from './support/stage1-pose-adapter'
import { streamCsv, streamPairRows } from './support/streams'
import { requireValue } from './support/require-value'
const read = (p: string) =>
  gunzipSync(readFileSync(new URL(`./fixtures/oracle/duel/${p}.gz`, import.meta.url))).toString()
it.each([2, 6])('s%s-l2 opt-in path-2 continuation stays diagnostic', (seed) => {
  const spec = { scenario: 'p1-glock-v2' as const, seed, level: 2, msec: 10 }
  const { a, b } = streamPairRows(spec)
  const stem = `p1-glock-v2-s${seed}-l2-m10`,
    in1 = parseIn(streamCsv({ ...spec, client: 'a' }, a)),
    in2 = parseIn(streamCsv({ ...spec, client: 'b' }, b))
  const rig = [
    parseCsv(read(`stage1-capture/${stem}-r1.out1.csv`)),
    parseCsv(read(`stage1-capture/${stem}-r1.out2.csv`)),
  ] as const
  const runs = []
  for (const mode of ['v1', 'pose-r1', 'pose-r2'] as const) {
    const repeats = mode === 'pose-r2' ? 2 : 1
    const rows = parsePoseRows(read(`stage1-pose/${stem}-r${repeats}.pose.csv`), rig)
    const events: ResyncEvent[] = []
    const pose = stage1PoseAdapter(rows, read(`stage1-pose/${stem}-r1.events.txt`))
    const m = replayCell(
      'pose-adapter',
      'duel/stage1-capture/',
      `${stem}-r1`,
      10,
      duelEnv(),
      in2,
      { events, pose: mode === 'v1' ? undefined : pose },
      in1,
    )
    runs.push({ events, overflow: isQuarantined(events, m.resyncSpec?.overflow) })
  }
  const [v1, r1, r2] = runs
  expect(r1).toEqual(r2)
  expect(v1?.events).toHaveLength(5)
  expect(v1?.overflow).toBe(true)
  const key = (v: ResyncEvent) => [v.ent, v.row, v.col, v.sim, v.rig]
  expect(r1?.events[0] && key(r1.events[0])).toEqual(v1?.events[0] && key(v1.events[0]))
  expect(r1?.events.every((e) => e.poseInjected)).toBe(true)
  expect(r1?.overflow).toBe(seed === 6)
  if (seed === 6) expect(r1?.events.map(key)).toEqual(v1?.events.map(key))
  else expect(r1?.events).toHaveLength(1)
})

it('restores an active flinch from observed command age with no future samples or raw aim-frame injection', () => {
  const stem = 'p1-glock-v2-s2-l2-m10'
  const rig = [1, 2].map((ent) => parseCsv(read(`stage1-capture/${stem}-r1.out${ent}.csv`)))
  const rows = parsePoseRows(read(`stage1-pose/${stem}-r1.pose.csv`), [
    requireValue(rig[0], 'rig[0]'),
    requireValue(rig[1], 'rig[1]'),
  ])
  const truncated = rows.map((entity) => new Map([...entity].filter(([row]) => row <= 863)))
  const event = read(`stage1-pose/${stem}-r1.events.txt`)
  const adapter = stage1PoseAdapter(
    [requireValue(truncated[0], 'truncated[0]'), requireValue(truncated[1], 'truncated[1]')],
    event,
  )
  const missingOnset = event.replace(/^DUZDMG t=208\.6100 victim=2.*$/m, '')
  expect(() =>
    stage1PoseAdapter(
      [requireValue(truncated[0], 'truncated[0]'), requireValue(truncated[1], 'truncated[1]')],
      missingOnset,
    ),
  ).toThrow(/unconfirmed flinch onset.*861/)
  const fake = new Game(loadArena(), 7).addPlayer(2, 'b', 'CT')
  fake.guns[2] = newGun('usp')
  fake.slot = 2
  const active = requireValue(rows[1].get(863), 'rows[1].get(863)')
  expect(active.frame).toBeGreaterThan(0)
  adapter.apply(fake, active, 866)
  expect([fake.painSeq, fake.painUntilTick]).toEqual([99, 869])
  expect(fake.aimFrame.frame).toBe(0)
  expect(fake.gait.yawBlendF).toBe(active.yawBlend)
})
