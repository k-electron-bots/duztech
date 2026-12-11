/** Emit queries from the shared terrain fixture, or verify the native replies. */
import { readFileSync } from 'node:fs'
import { nativeTerrainResult, parseNativeHeader, parsePlayer } from '../src/hlds-adapter'
import { ARENA_CASES } from '../test/terrain-fixture'

const [path] = process.argv.slice(2)
if (!path) {
  for (const c of ARENA_CASES) console.log(...c.feet, c.yaw, Number(!!c.ducked))
} else {
  const rows = readFileSync(path, 'utf8').trimEnd().split('\n')
  parseNativeHeader(rows.shift() ?? '', 2)
  if (rows.pop() !== 'Q 0 terrain-complete' || rows.length !== ARENA_CASES.length)
    throw Error('not a complete native fixture run')
  for (const [i, c] of ARENA_CASES.entries()) {
    const got = nativeTerrainResult(parsePlayer(rows[i], 1))
    const differences = Object.entries(c.expect).flatMap(([key, want]) => {
      const value = got[key as keyof typeof got]
      return Math.abs(value - want) > 1e-5 ? [{ key, want, value }] : []
    })
    console.log(JSON.stringify({ index: i, name: c.name, got, differences }))
    if (differences.length) process.exitCode = 1
  }
}
