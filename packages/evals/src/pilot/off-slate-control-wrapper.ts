/** Held for independent review. This entrypoint runs a real replica if invoked with a valid plan. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseClientMsg } from '@duztech/protocol'
import { createPrivateReplica } from './private-replica'
import { openSource, sha256 } from './receipt-stream'

const wrapper = fileURLToPath(import.meta.url)
const git = (...args: string[]) =>
  execFileSync('git', ['-C', dirname(wrapper), ...args], { encoding: 'utf8' }).trim()
const check: (ok: unknown, msg: string) => asserts ok = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const [planPath, expectedPlanDigest, output, expectedHead] = process.argv.slice(2)
check(
  process.argv.length === 6 && isAbsolute(planPath) && isAbsolute(output),
  'absolute plan and fresh output paths required',
)
const planBytes = readFileSync(planPath)
check(sha256(planBytes) === expectedPlanDigest, 'plan digest differs from independent approval')
const p = JSON.parse(planBytes.toString('utf8'))
const root = git('rev-parse', '--show-toplevel')
check(
  /^[a-f0-9]{40}$/.test(expectedHead) &&
    p.head === expectedHead &&
    git('rev-parse', 'HEAD') === expectedHead &&
    p.tree === git('rev-parse', 'HEAD^{tree}') &&
    !git('status', '--porcelain'),
  'not the reviewed clean checkout',
)
check(
  p.schema === 'replica-off-slate-plan/1' &&
    p.attempt === 'replica-only-20999-a01' &&
    p.seed === 20999 &&
    p.startTick === 1 &&
    p.priorSeq === 0 &&
    p.cap === 5 &&
    p.node === process.version &&
    p.nodeSha256 === sha256(readFileSync(process.execPath)) &&
    p.wrapperSha256 === sha256(readFileSync(wrapper)) &&
    p.lockSha256 === sha256(readFileSync(join(root, 'pnpm-lock.yaml'))),
  'wrong scope or toolchain pins',
)
const tsx = realpathSync(join(root, 'node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/cli.mjs'))
check(
  process.cwd() === root &&
    process.env.PILOT_EXECUTION_CWD === root &&
    tsx.startsWith(`${root}/node_modules/`) &&
    p.tsxPath === tsx &&
    p.tsxSha256 === sha256(readFileSync(tsx)) &&
    p.nodePath === realpathSync(process.execPath) &&
    process.env.NODE_OPTIONS === undefined &&
    process.env.NODE_PATH === undefined,
  'wrong reviewed checkout, runtime or launcher pins',
)
check(Array.isArray(p.packets) && p.packets.length === 12, 'missing frozen packet bytes')
const packets: Buffer[] = p.packets.map(
  (row: { seat: number; sha256: string; base64: string }, i: number) => {
    check(row.seat === i + 1 && typeof row.base64 === 'string', 'bad packet seat')
    const raw = Buffer.from(row.base64, 'base64')
    check(
      raw.toString('base64') === row.base64 && sha256(raw) === row.sha256,
      'packet bytes differ from plan',
    )
    const msg = parseClientMsg(new TextDecoder('utf-8', { fatal: true }).decode(raw))
    check(
      msg?.t === 'input' &&
        msg.cmds.length === 5 &&
        msg.cmds.every(
          (c, j) =>
            c.seq === j + 1 &&
            c.viewTick === 1 &&
            c.forward === 0 &&
            c.side === 0 &&
            c.pitch === 0 &&
            c.yaw === (i % 2 === 0 ? 0 : 180) &&
            c.slot === 0 &&
            !c.jump &&
            !c.duck &&
            !c.walk &&
            !c.fire &&
            !c.reload &&
            !c.scope &&
            c.up === undefined &&
            c.seed === undefined &&
            c.firePresses === undefined &&
            c.flashlight === undefined &&
            c.drop === undefined &&
            c.suicide === undefined &&
            c.lastinv === undefined &&
            c.autoSwitch === undefined,
        ),
      'packet not in neutral control scope',
    )
    return raw
  },
)
check(
  basename(output) === p.attempt &&
    !realpathSync(dirname(output)).startsWith(`${root}/`) &&
    realpathSync(dirname(output)) !== root,
  'evidence destination must be fresh and outside checkout',
)
mkdirSync(output, { mode: 0o700 })
const save = (name: string, bytes: Uint8Array | string) =>
  writeFileSync(join(output, name), bytes, { flag: 'wx', mode: 0o400 })
save('pre-run-plan.json', planBytes)
let driver: ReturnType<typeof createPrivateReplica> | undefined
let reason = 'not completed'
let captureSaved = false
try {
  const identity = {
    attempt: p.attempt,
    side: 'replica',
    build: expectedHead,
    producer: p.wrapperSha256,
  } as const
  driver = createPrivateReplica(identity, p.seed, p.cap, p.startTick, p.priorSeq)
  driver.start()
  driver.admit(packets)
  for (let n = 0; n < 5; n++) {
    driver.step()
    const status = driver.status()
    if (status.sealed) {
      reason = status.terminal
        ? 'unexpected early terminal'
        : 'producer sealed for independent inspection'
      break
    }
  }
  const capture = driver.rawCapture()
  save('producer.jsonl', capture.bytes)
  captureSaved = true
  const observed = openSource(capture, identity).end
  check(
    observed.reason === 'command-cap' && observed.tick === 6,
    'not the declared cap; retained for review',
  )
} catch (e) {
  reason = String(e)
  process.exitCode = 1
  if (driver && !captureSaved && driver.status().sealed) {
    save('producer.jsonl', driver.rawCapture().bytes)
    captureSaved = true
  }
} finally {
  save(
    'producer-outcome.json',
    `${JSON.stringify({ reason, captureSaved, status: driver?.status() ?? null })}\n`,
  )
}
