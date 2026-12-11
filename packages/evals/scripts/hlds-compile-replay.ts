/** Offline transport compiler. Produces replica packets; never starts or connects to an engine. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CmdSchema } from '@duztech/protocol'
import { commonReplaySequence, type ReplayBaseline } from '@duztech/room'

const [capture, baselinePath] = process.argv.slice(2)
if (!capture || !baselinePath || process.argv.length !== 4)
  throw Error('need a capture and a twelve-seat server-side baseline file')
const source = readFileSync(capture)
const rawBaseline = readFileSync(baselinePath)
const baseline: ReplayBaseline = JSON.parse(rawBaseline.toString('utf8'))
const seats = 12
const replicaStartTick = baseline.tick
const records = source.toString('utf8').trimEnd().split('\n')
const priorSeq = commonReplaySequence(baseline, (records.length - 1) * 5)
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const int = (s: string) => {
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s))) throw Error(`bad integer: ${s}`)
  return Number(s)
}
const f32 = (s: string, limit: number) => {
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) throw Error('bad float token')
  const n = Math.fround(Number(s)) // C parser reads binary32 via sscanf %f.
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw Error('native float out of range')
  return n
}
let batches = 0
let terminal = false
const out: string[] = []
for (const row of records) {
  const { tick, batch } = JSON.parse(row) as { tick: number; batch: string | null }
  if (
    terminal ||
    !Number.isSafeInteger(tick) ||
    tick < 0 ||
    (typeof batch !== 'string' && batch !== null)
  )
    throw Error('malformed capture or record after terminal')
  const start = batches * 5
  if (batch === null) {
    if (tick <= start - 5 || tick > start) throw Error('bad terminal coordinate')
    terminal = true
    continue
  }
  if (tick !== start) throw Error('non-contiguous input batches')
  const lines = batch.split('\n')
  if (lines.shift() !== `A ${tick} ${seats}` || lines.pop() !== '' || lines.length !== 5 * seats)
    throw Error('malformed batch')
  const cmds = Array.from({ length: seats }, () => [] as ReturnType<typeof CmdSchema.parse>[])
  for (const [j, line] of lines.entries()) {
    const [tag, step, seat, forward, side, pitch, yaw, buttons, slot, walk, ...extra] =
      line.split(' ')
    const i = j % seats
    const k = Math.floor(j / seats)
    if (tag !== 'C' || extra.length || int(step) !== k || int(seat) !== i + 1)
      throw Error('bad command order')
    const bits = int(buttons)
    const walkBit = int(walk)
    if (bits > 10247 || bits & ~10247 || (k !== 0 && bits & 8192) || walkBit > 1)
      throw Error('unsupported input bits or reload outside command 0')
    cmds[i].push(
      CmdSchema.parse({
        seq: priorSeq + 1 + tick + k,
        forward: f32(forward, 1),
        side: f32(side, 1),
        pitch: f32(pitch, 89),
        yaw: f32(yaw, 360),
        fire: !!(bits & 1),
        jump: !!(bits & 2),
        duck: !!(bits & 4),
        scope: !!(bits & 2048),
        reload: !!(bits & 8192),
        slot: int(slot),
        walk: walkBit === 1,
        viewTick: replicaStartTick + tick,
      }),
    )
  }
  out.push(
    JSON.stringify({
      tick,
      packets: cmds.map((commands, i) => ({
        seat: i + 1,
        message: { t: 'input', cmds: commands },
      })),
    }),
  )
  batches++
}
if (!batches || !terminal) throw Error('capture missing commands or terminal')
const packets = `${out.join('\n')}\n`
console.error(
  JSON.stringify({
    sourceSha256: sha(source),
    translatedPacketsSha256: sha(packets),
    batches,
    replicaStartTick,
    priorSeq,
    baselineSha256: sha(rawBaseline),
    commandMsec: 10,
    status: 'transport compilation only; playback not approved or measured',
  }),
)
process.stdout.write(packets)
