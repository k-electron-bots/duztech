import { createHash } from 'node:crypto'

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
export type Identity = {
  attempt: string
  side: 'reference' | 'replica'
  build: string
  producer: string
}
export type BytesRef = { offset: number; length: number; hash: string }
export type Capture = { identity: Identity; hash: string; bytes: Uint8Array }
export type End = 'first-round-end' | 'command-cap' | 'invalid'

const header = (identity: Identity) => ({ type: 'pilot-source/1', ...identity })
const line = (row: object) => Buffer.from(`${JSON.stringify(row)}\n`)

/** Byte references count UTF-8 bytes, include the final LF and never cover part of a row. */
export class SourceCapture {
  private chunks: Buffer[]
  private length: number
  private ended = false
  private ordinal = 0
  private readonly identity: Identity

  constructor(identity: Identity) {
    this.identity = { ...identity }
    const first = line(header(this.identity))
    this.chunks = [first]
    this.length = first.length
  }

  record(row: Record<string, unknown>): BytesRef {
    if (this.ended) throw Error('capture already sealed')
    const bytes = line({ ...row, type: 'record', ordinal: this.ordinal++ })
    const ref = { offset: this.length, length: bytes.length, hash: sha256(bytes) }
    this.chunks.push(bytes)
    this.length += bytes.length
    return ref
  }

  seal(reason: End, tick: number): Capture {
    if (this.ended) throw Error('capture already sealed')
    this.ended = true
    const bytes = Buffer.concat([
      ...this.chunks,
      line({ type: 'end', reason, tick, count: this.ordinal }),
    ])
    this.chunks = []
    return { identity: { ...this.identity }, bytes, hash: sha256(bytes) }
  }
}

export function openSource(capture: Capture, identity: Identity) {
  const bytes = Buffer.from(capture.bytes)
  if (sha256(bytes) !== capture.hash || !bytes.length || bytes.at(-1) !== 10)
    throw Error('capture hash or final LF mismatch')
  const records = new Map<number, { length: number; hash: string; row: Record<string, unknown> }>()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let offset = 0
  let ordinal = 0
  let end: { reason: End; tick: number } | undefined
  for (;;) {
    const lf = bytes.indexOf(10, offset)
    if (lf < 0) break
    const slice = bytes.subarray(offset, lf + 1)
    const row = JSON.parse(decoder.decode(slice))
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('bad capture row')
    if (offset === 0) {
      if (!line(header(identity)).equals(slice) || !line(header(capture.identity)).equals(slice))
        throw Error('side or source identity mismatch')
    } else if (lf === bytes.length - 1) {
      if (
        row.type !== 'end' ||
        row.count !== ordinal ||
        !Number.isSafeInteger(row.tick) ||
        row.tick < 0 ||
        !['first-round-end', 'command-cap', 'invalid'].includes(row.reason)
      )
        throw Error('bad capture terminal')
      end = { reason: row.reason, tick: row.tick }
    } else {
      if (row.type !== 'record' || row.ordinal !== ordinal++) throw Error('bad record order')
      records.set(offset, { length: slice.length, hash: sha256(slice), row })
    }
    offset = lf + 1
  }
  if (!end || !ordinal) throw Error('missing capture records or terminal')
  return {
    end,
    count: ordinal,
    records: () =>
      [...records.entries()].map(([offset, { length, hash, row }]) => ({
        ref: { offset, length, hash },
        row: structuredClone(row),
      })),
    resolve(ref: BytesRef) {
      const record = records.get(ref.offset)
      if (!record || record.length !== ref.length || record.hash !== ref.hash)
        throw Error('byte range or row digest mismatch')
      return structuredClone(record.row)
    },
  }
}

/** Verify a receipt pair covers its two producer rows, not only the intended sequence. */
export function verifyApplied(
  source: ReturnType<typeof openSource>,
  accepted: BytesRef,
  consumed: BytesRef,
) {
  const a = source.resolve(accepted)
  const c = source.resolve(consumed)
  if (
    a.stage !== 'admission' ||
    a.accepted !== true ||
    c.stage !== 'applied' ||
    a.playerId !== c.playerId ||
    !Number.isSafeInteger(a.operation) ||
    !Number.isSafeInteger(c.operation) ||
    Number(a.operation) >= Number(c.operation) ||
    !Number.isSafeInteger(a.tick) ||
    !Number.isSafeInteger(c.tick) ||
    Number(a.tick) > Number(c.tick) ||
    a.seq !== c.seq ||
    typeof a.expectedInput !== 'object' ||
    !a.expectedInput ||
    JSON.stringify(a.expectedInput) !== JSON.stringify(c.input)
  )
    throw Error('applied payload differs from admitted intent')
}

export function openPair(a: Capture, b: Capture, reference: Identity, replica: Identity) {
  if (
    reference.side !== 'reference' ||
    replica.side !== 'replica' ||
    reference.attempt !== replica.attempt ||
    a.hash === b.hash ||
    a.bytes === b.bytes
  )
    throw Error('swapped or reused side capture')
  return [openSource(a, reference), openSource(b, replica)] as const
}
