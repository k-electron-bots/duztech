import { describe, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { parseIn } from './support/duel'
import { streamCsv, streamPairRows } from './support/streams'
import { loadVictimCsv, reconF32 } from './support/gait-replay'
import { SPIKE } from '../src/movement'
import type { ResyncEvent } from './support/resync'

const DIR = 'test/fixtures/oracle/duel/stage1-capture'

function spikeRun(cell: string, fromRow: number, toRow: number): { match: number; total: number; firstBad: string } {
  const spec = { scenario: 'p1-glock-v2' as const, seed: Number(cell[1]), level: Number(cell[4]), msec: 10 }
  const stem = `p1-glock-v2-${cell}-m10-r1`
  const csv = loadVictimCsv(`${DIR}/${stem}.out2.csv.gz`)
  const { a, b } = streamPairRows(spec)
  const events: ResyncEvent[] = []
  let match = 0, total = 0, firstBad = ''
  replayCell('s1t', 'duel/stage1-capture/', stem, 10, duelEnv(),
    parseIn(streamCsv({ ...spec, client: 'b' }, b)),
    { events,
      onTick: (g, ps, k) => {
        const row = k + 1
        if (row < fromRow || row > toRow) return
        const p = ps[1]
        const rx = csv.ox[k], ry = csv.oy[k], rz = csv.oz[k]
        const okX = Object.is(p.move.pos[0], rx)
        const okY = Object.is(p.move.pos[1], ry)
        const okZ = Object.is(Math.fround(p.move.pos[2] + 36), rz)
        total++
        if (okX && okY && okZ) match++
        else if (!firstBad) firstBad = `row ${row}: sim (${p.move.pos[0].toPrecision(12)}, ${p.move.pos[1].toPrecision(12)}, ${(p.move.pos[2] + 36).toPrecision(12)}) rig (${rx.toPrecision(12)}, ${ry.toPrecision(12)}, ${rz.toPrecision(12)}) okX=${okX} okY=${okY} okZ=${okZ}`
      } },
    parseIn(streamCsv({ ...spec, client: 'a' }, a)),
  )
  return { match, total, firstBad }
}

describe('spike B: float32 origin accumulation', () => {
  it('s6-l2 rows 720-776 and s2-l2 row 106', { timeout: 300000 }, () => {
    SPIKE.f32Origin = true
    const r1 = spikeRun('s6-l2', 720, 776)
    console.log(`s6-l2 rows 720-776: ${r1.match}/${r1.total} bit-for-bit`)
    if (r1.firstBad) console.log(`  first mismatch: ${r1.firstBad}`)
    const r2 = spikeRun('s2-l2', 1, 106)
    console.log(`s2-l2 rows 1-106: ${r2.match}/${r2.total} bit-for-bit (judge asked for row 106)`)
    if (r2.firstBad) console.log(`  first mismatch: ${r2.firstBad}`)
    SPIKE.f32Origin = false
  })
})
