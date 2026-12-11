import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { parseCsv } from './support/divergence'
import { parsePoseRows } from './support/resync-pose'
import { requireValue } from './support/require-value'

const raw = (p: string) =>
  gunzipSync(readFileSync(new URL(`./fixtures/oracle/duel/${p}.gz`, import.meta.url)))
const hash = (b: Buffer) => createHash('md5').update(b).digest('hex')

it.each([
  {
    seed: 2,
    rows: 4521,
    diff: 212,
    out: ['e12561adbc1c68109b611c5c46b53817', '22e98153247bc43de295b8669c5c9941'],
    pose: ['b01758f1cc9fb5a3dfea49aff34196f5', 'da95fc6361defda9c429292fca6fc2dd'],
    event: 'b6d0306b547e13efaa7120370b8cf076',
  },
  {
    seed: 6,
    rows: 4402,
    diff: 220,
    out: ['ae4a6a1a1a9a250aff201736c4e6d85e', 'e107c7467bf3e574bc4ee90588fcbac3'],
    pose: ['6dbf916ecd932b4d2600c2611372315f', 'e3e7c50f5be2d5919cb069a5054b50e3'],
    event: 'd4c766e1b219380e773c40939c4540d0',
  },
])(
  'validates both raw pose repeats for s$seed-l2 against the exact out.csv rows',
  ({ seed, rows, diff, out, pose, event }) => {
    const stem = `p1-glock-v2-s${seed}-l2-m10`
    const a = raw(`stage1-capture/${stem}-r1.out1.csv`)
    const b = raw(`stage1-capture/${stem}-r1.out2.csv`)
    expect([hash(a), hash(b)]).toEqual(out)
    const rig = [parseCsv(a.toString()), parseCsv(b.toString())] as const
    const r1 = raw(`stage1-pose/${stem}-r1.pose.csv`)
    const r2 = raw(`stage1-pose/${stem}-r2.pose.csv`)
    expect([hash(r1), hash(r2)]).toEqual(pose)
    expect(hash(raw(`stage1-pose/${stem}-r1.events.txt`))).toBe(event)
    const p1 = parsePoseRows(r1.toString(), rig)
    const p2 = parsePoseRows(r2.toString(), rig)
    const changed = []
    for (const ent of [0, 1] as const) {
      expect(p1[ent].size).toBe(rows)
      for (const [row, { frame, ...rest }] of p1[ent]) {
        const { frame: other, ...same } = requireValue(p2[ent].get(row), 'p2[ent].get(row)')
        expect(rest).toEqual(same)
        if (frame !== other) changed.push([ent, row])
      }
    }
    expect(changed).toHaveLength(diff)
  },
)
