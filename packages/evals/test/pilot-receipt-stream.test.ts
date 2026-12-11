import { expect, it } from 'vitest'
import {
  type Identity,
  openPair,
  openSource,
  sha256,
  SourceCapture,
  verifyApplied,
} from '../src/pilot/receipt-stream'

const reference = {
  attempt: 'fixture-01',
  side: 'reference',
  build: 'native-fixture',
  producer: 'ref-fixture',
} as const
const replica = {
  attempt: 'fixture-01',
  side: 'replica',
  build: 'replica-fixture',
  producer: 'replica-fixture',
} as const
function fixture(identity: Identity, changed = false) {
  const stream = new SourceCapture(identity)
  const admission = stream.record({
    stage: 'admission',
    operation: 1,
    tick: 2,
    accepted: true,
    playerId: 1,
    seq: 3,
    expectedInput: { movement: 1 },
    label: 'café',
  })
  const consumption = stream.record({
    stage: 'applied',
    operation: 2,
    tick: 3,
    playerId: 1,
    seq: 3,
    input: { movement: changed ? 2 : 1 },
  })
  return { capture: stream.seal('first-round-end', 4), admission, consumption }
}

it('resolves exact complete UTF-8 rows independently for each side and validates payload', () => {
  const a = fixture(reference)
  const b = fixture(replica)
  const [r, s] = openPair(a.capture, b.capture, reference, replica)
  verifyApplied(r, a.admission, a.consumption)
  verifyApplied(s, b.admission, b.consumption)
  expect(r.resolve(a.admission).label).toBe('café')
  expect(r.end).toEqual({ reason: 'first-round-end', tick: 4 })
})

it('rejects swapped/reused captures and byte-range, row-digest and capture-digest changes', () => {
  const a = fixture(reference)
  const b = fixture(replica)
  expect(() => openPair(b.capture, a.capture, reference, replica)).toThrow(
    'side or source identity',
  )
  expect(() => openPair(a.capture, a.capture, reference, replica)).toThrow('swapped or reused')
  const view = openSource(a.capture, reference)
  for (const ref of [
    { ...a.admission, offset: a.admission.offset + 1 },
    { ...a.admission, length: a.admission.length - 1 },
    { ...a.admission, hash: '0'.repeat(64) },
  ])
    expect(() => view.resolve(ref)).toThrow('byte range or row digest mismatch')
  expect(() => openSource({ ...a.capture, hash: '0'.repeat(64) }, reference)).toThrow(
    'capture hash',
  )
  const bytes = Buffer.from(a.capture.bytes).subarray(
    0,
    a.consumption.offset + a.consumption.length,
  )
  expect(() => openSource({ ...a.capture, bytes, hash: sha256(bytes) }, reference)).toThrow(
    'bad capture terminal',
  )
})

it('rejects the same seat and sequence when raw applied payload differs', () => {
  const a = fixture(reference, true)
  expect(() => verifyApplied(openSource(a.capture, reference), a.admission, a.consumption)).toThrow(
    'applied payload differs',
  )
})
