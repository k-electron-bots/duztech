import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('starts each replica seat after the attested prior ack, never at rejected seq 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hlds-command-fixture-'))
  try {
    const path = join(dir, 'capture.jsonl')
    const batch =
      'A 0 12\n' +
      Array.from({ length: 5 }, (_, k) =>
        Array.from({ length: 12 }, (_, i) => i + 1)
          .map((seat) => `C ${k} ${seat} 0 0 0 0 0 0 0\n`)
          .join(''),
      ).join('')
    writeFileSync(
      path,
      `${JSON.stringify({ tick: 0, batch })}\n${JSON.stringify({ tick: 5, batch: null })}\n`,
    )
    const baseline = join(dir, 'baseline.json')
    const script = fileURLToPath(new URL('../scripts/hlds-compile-replay.ts', import.meta.url))
    for (const [prior, expected] of [
      [0, [1, 2, 3, 4, 5]],
      [41, [42, 43, 44, 45, 46]],
    ] as const) {
      writeFileSync(
        baseline,
        JSON.stringify({
          tick: 300,
          seats: Array.from({ length: 12 }, (_, i) => ({
            seat: i + 1,
            playerId: i + 1,
            lastSeq: prior,
            queued: 0,
          })),
        }),
      )
      const output = execFileSync('tsx', [script, path, baseline], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const first = JSON.parse(output)
      expect(
        first.packets.map((p: { message: { cmds: { seq: number }[] } }) =>
          p.message.cmds.map((c) => c.seq),
        ),
      ).toEqual(Array.from({ length: 12 }, () => expected))
      expect(first.packets[0].message.cmds[0].viewTick).toBe(300)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
