import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { parseCsv } from './support/divergence'
import { parseFirePoseRows, parseGaitOrderRows } from './support/pose-probe'
import { parsePoseRows } from './support/resync-pose'
import { requireValue } from './support/require-value'

const raw = (p: string) =>
  gunzipSync(readFileSync(new URL(`./fixtures/oracle/duel/${p}.gz`, import.meta.url)))
const plain = (p: string) => readFileSync(new URL(`./fixtures/oracle/duel/${p}`, import.meta.url))
const hash = (b: Buffer) => createHash('md5').update(b).digest('hex')

const stem = 'p1-glock-v2-s7-l4-m10'
const rig = [
  parseCsv(raw(`stage1-capture/${stem}-r1.out1.csv`).toString()),
  parseCsv(raw(`stage1-capture/${stem}-r1.out2.csv`).toString()),
] as const

it('keeps the s7-l4 probe capture hash-neutral against the committed out.csv rows', () => {
  expect(hash(raw(`stage1-capture/${stem}-r1.out1.csv`))).toBe('7c1cf0bed8bd6f2014198c27d669c3a4')
  expect(hash(raw(`stage1-capture/${stem}-r1.out2.csv`))).toBe('c21d0bf3bc50920343527b93276daaa8')
  expect(hash(raw(`stage1-pose/${stem}-r1.pose.csv`))).toBe('954a1ac2d8ee942743aacb90f7f00c9b')
  expect(hash(raw(`stage1-pose/${stem}-r2.pose.csv`))).toBe('44a83f8b94e14044b5fd591f47ccd7d3')
  expect(hash(raw(`stage1-pose/${stem}-r1.events.txt`))).toBe('cc8ba5adfc9f6b13995bde3bea351e83')
  expect(hash(plain(`stage1-capture/${stem}-r1.events.txt`))).toBe(
    'cc8ba5adfc9f6b13995bde3bea351e83',
  )
  expect(hash(plain(`stage1-pose/${stem}-r1.order.txt`))).toBe('41794522c50924b60b2357e372e52d0b')
  expect(hash(plain(`stage1-pose/${stem}-r1.firepose.csv`))).toBe(
    '1aa20fce8aa56f2007b359214596a3ee',
  )
  expect(hash(plain(`stage1-pose/${stem}-r1.gaitorder.csv`))).toBe(
    'da1ba61a61e8bb1e8205f879a6a163be',
  )
})

it('validates both raw s7-l4 pose repeats against the exact out.csv rows', () => {
  const p1 = parsePoseRows(raw(`stage1-pose/${stem}-r1.pose.csv`).toString(), rig)
  const p2 = parsePoseRows(raw(`stage1-pose/${stem}-r2.pose.csv`).toString(), rig)
  const changed = []
  for (const ent of [0, 1] as const) {
    expect(p1[ent].size).toBe(6568)
    for (const [row, { frame, ...rest }] of p1[ent]) {
      const { frame: other, ...same } = requireValue(p2[ent].get(row), 'p2[ent].get(row)')
      expect(rest).toEqual(same)
      if (frame !== other) changed.push([ent, row])
    }
  }
  expect(changed).toHaveLength(280)
})

it('reads every at-shot victim pose as the keyed end-of-command sidecar state', () => {
  const pose = parsePoseRows(raw(`stage1-pose/${stem}-r1.pose.csv`).toString(), rig)
  const shots = parseFirePoseRows(
    plain(`stage1-pose/${stem}-r1.firepose.csv`).toString(),
    requireValue(rig[1], 'rig[1]'),
  )
  expect(shots).toHaveLength(110)
  for (const s of shots) {
    expect(s.attRow - s.outRow).toBe(1)
    const keyed = requireValue(
      requireValue(pose[1], 'pose[1]').get(s.outRow),
      'pose[1].get(s.outRow)',
    )
    expect(s.gaitYaw).toBe(keyed.gaitYaw)
    expect(s.yawBlend).toBe(keyed.yawBlend)
    expect(s.blend0).toBe(keyed.blend0)
    expect(s.blend1).toBe(keyed.blend1)
  }
})

it('rules out an update-order edge at the row-3285 shot with the mechanical discriminator', () => {
  const pose = parsePoseRows(raw(`stage1-pose/${stem}-r1.pose.csv`).toString(), rig)
  const shots = parseFirePoseRows(
    plain(`stage1-pose/${stem}-r1.firepose.csv`).toString(),
    requireValue(rig[1], 'rig[1]'),
  )
  const order = parseGaitOrderRows(
    plain(`stage1-pose/${stem}-r1.gaitorder.csv`).toString(),
    rig,
    [3280, 3290],
  )
  expect(order).toHaveLength(44)
  const shot = requireValue(
    shots.find((s) => s.attRow === 3285),
    'shots.find((s) => s.attRow === 3285)',
  )
  expect(shot.outRow).toBe(3284)
  const keyed = requireValue(requireValue(pose[1], 'pose[1]').get(3284), 'pose[1].get(3284)')
  expect(shot.origin).toEqual(keyed.prevGaitOrigin)
  expect(shot.gaitYaw).toBe(keyed.gaitYaw)
  expect(shot.blend0).toBe(keyed.blend0)
  // A victim gait update keyed to out_row + 1 with order < gait_order_at_shot would prove
  // the update ran before the shot (true update-order edge). None exists: the victim's
  // row-3285 updates sit at orders 81/82, after the shot's counter value 78.
  const nextRowUpdates = order.filter((u) => u.ent === 2 && u.outRow === shot.outRow + 1)
  expect(nextRowUpdates.map((u) => u.order)).toEqual([81, 82])
  expect(nextRowUpdates.some((u) => u.order < shot.gaitOrderAtShot)).toBe(false)
  expect(shot.gaitOrderAtShot).toBe(78)
  // Interleave: per row, the attacker's update pair lands before the victim's, and each
  // entity's PRE lands before its POST.
  for (const ent of [1, 2] as const) {
    for (let row = 3280; row <= 3290; row++) {
      const pair = order.filter((u) => u.ent === ent && u.outRow === row)
      expect(pair.map((u) => u.phase)).toEqual([0, 1])
      expect(requireValue(pair[0], 'pair[0]').order).toBeLessThan(
        requireValue(pair[1], 'pair[1]').order,
      )
    }
  }
  for (let row = 3280; row <= 3290; row++) {
    const att = requireValue(
      order.find((u) => u.ent === 1 && u.outRow === row && u.phase === 1),
      'order.find((u) => u.ent === 1 && u.outRow === row && u.phase === 1)',
    )
    const vic = requireValue(
      order.find((u) => u.ent === 2 && u.outRow === row && u.phase === 0),
      'order.find((u) => u.ent === 2 && u.outRow === row && u.phase === 0)',
    )
    expect(att.order).toBeLessThan(vic.order)
  }
})
