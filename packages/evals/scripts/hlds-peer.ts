/** Local preflight peer. Never eligible for accumulated matches. */
import { createHash } from 'node:crypto'
import { createWriteStream, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'
import {
  commandBatch,
  HldsSeat,
  parseNativeHeader,
  observeNative,
  parseEvent,
  parsePlayer,
  parseView,
  snapshotHead,
} from '../src/hlds-adapter'
import { agentSeed, assertWeights, mlpPolicy } from '../src/policy'

const [
  path,
  weightsPath,
  expectedHash,
  temperatureText,
  seedText,
  cellText,
  seatText,
  maxText,
  output,
] = process.argv.slice(2)
if (!path?.startsWith('/') || !output || (lstatSync(dirname(path)).mode & 0o077) !== 0)
  throw Error('need a private absolute socket path and output path')
const [temperature, matchSeed, cell, seatCount, maxTicks] = [
  temperatureText,
  seedText,
  cellText,
  seatText,
  maxText,
].map(Number)
if (
  !Number.isFinite(temperature) ||
  temperature <= 0 ||
  ![matchSeed, cell, maxTicks].every(Number.isSafeInteger) ||
  maxTicks <= 0 ||
  ![2, 12].includes(seatCount)
)
  throw Error('bad preflight args')
// The launcher exports these gates once for both the native server and this peer.
const modeFlags = {
  smokePlacement: process.env.DUZ_EVAL_SMOKE !== undefined,
  terrainFixture: process.env.DUZ_EVAL_TERRAIN !== undefined,
  nativeTrace: process.env.DUZ_EVAL_TRACE !== undefined,
  legacyDuel: process.env.DUZ_DUEL !== undefined,
  legacyReplay: process.env.DUZ_IN !== undefined,
}
if (
  process.env.DUZ_EVAL_SOCKET !== path ||
  Number(process.env.DUZ_EVAL_SEATS) !== seatCount ||
  modeFlags.terrainFixture ||
  modeFlags.nativeTrace ||
  modeFlags.legacyDuel ||
  modeFlags.legacyReplay ||
  modeFlags.smokePlacement !== (seatCount === 2)
)
  throw Error('unexpected HLDS preflight mode flags')
const bytes = readFileSync(weightsPath)
const weightsHash = createHash('sha256').update(bytes).digest('hex')
if (weightsHash !== expectedHash) throw Error('weights SHA-256 mismatch')
const weights = JSON.parse(bytes.toString('utf8')) as Parameters<typeof assertWeights>[0]
assertWeights(weights)
const seatSeeds = Array.from({ length: seatCount }, (_, i) => agentSeed(matchSeed, cell, i))
const seats = seatSeeds.map((seed) => new HldsSeat(mlpPolicy(weights, seed, temperature)))
const record = createWriteStream(`${output}.jsonl`, { flags: 'wx', mode: 0o600 })
const listener = createServer({ allowHalfOpen: true }, (conn) => {
  listener.close()
  void run(conn)
})
listener.maxConnections = 1
process.umask(0o077)
listener.listen(path)
const deadline = setTimeout(() => {
  listener.close()
  record.end()
  process.exitCode = 1
}, 50000)

async function run(conn: Socket) {
  clearTimeout(deadline)
  conn.setTimeout(4000, () => conn.destroy(Error('native observation timeout')))
  const rl = createInterface({ input: conn, crlfDelay: Infinity, terminal: false })
  const input = rl[Symbol.asyncIterator]()
  const line = async () => {
    const r = await input.next()
    if (r.done || !r.value || r.value.length > 2048)
      throw Error('native stream truncated or oversized')
    return r.value
  }
  let tick = -5,
    winner = 0,
    terminal = '',
    gunKills = 0,
    liveTicks = 0,
    stopRequested = false
  let nativeWire: ReturnType<typeof parseNativeHeader> | null = null
  try {
    nativeWire = parseNativeHeader(await line(), seatCount)
    for (;;) {
      const row = await line()
      if (row.startsWith('Q ')) {
        const [, t, reason] = row.split(' ')
        if (
          Number(t) !== tick ||
          !((winner && reason === 'round-complete') || (stopRequested && reason === 'peer-stop'))
        )
          throw Error('native stopped without matching end')
        terminal = reason
        break
      }
      const head = snapshotHead(row)
      if (head.tick <= tick || head.tick > tick + 5 || (!head.winner && head.tick !== tick + 5))
        throw Error('bad native tick sequence')
      tick = head.tick
      winner = head.winner
      liveTicks = head.liveTicks
      const players = [],
        view = [],
        events = []
      for (let i = 1; i <= seatCount; i++) players.push(parsePlayer(await line(), i))
      for (let i = 1; i <= seatCount; i++) view.push(parseView(await line(), i, seatCount))
      for (let i = 0; i < head.events; i++) events.push(parseEvent(await line(), seatCount))
      gunKills += events.filter(
        (e) => e.kind === 7 && e.arg && e.arg !== e.seat && e.weapon && e.weapon !== 29,
      ).length
      const native = { ...head, players, view, events }
      const obs = seats.map((_, index) => observeNative(native, index + 1))
      const actions =
        winner || tick >= maxTicks ? null : seats.map((s, index) => s.decide(obs[index]))
      const batch = actions ? commandBatch(tick, seats, actions) : null
      record.write(`${JSON.stringify({ tick, obs, events, actions, batch })}\n`)
      if (batch) conn.write(batch)
      else if (!winner) {
        stopRequested = true
        conn.write('STOP\n')
      }
    }
  } catch (e) {
    terminal = `aborted: ${e instanceof Error ? e.message : String(e)}`
    process.exitCode = 1
  } finally {
    rl.close()
    conn.end()
    record.end()
    writeFileSync(
      `${output}.json`,
      `${JSON.stringify({
        game: 'reference',
        modeFlags,
        weightsHash,
        temperature,
        matchSeed,
        seatSeeds,
        cell,
        obsVersion: weights.obsVersion,
        nativeWire,
        cadence: { tickHz: 100, decisionHz: 20, cmdsPerMessage: 5 },
        clock: 'real-time engine frames; 10 ms msec per command',
        tick,
        winner: winner || null,
        gunKills,
        openRoundTicks: winner ? 0 : liveTicks,
        terminal,
        firstDivergence: null,
        divergenceNotMeasured: 'unpaired preflight',
        preflight: true,
      })}\n`,
      { flag: 'wx', mode: 0o600 },
    )
  }
}
