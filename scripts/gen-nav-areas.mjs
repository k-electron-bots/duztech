#!/usr/bin/env node
// Converts the oracle nav adjacency export (committed fixture, aim_duztec.nav areas: extents and the four connection
// lists) into the replica's data file. Run: node scripts/gen-nav-areas.mjs   (add --check to fail when stale).
import { readFileSync, writeFileSync } from 'node:fs'

const src = 'packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.adjacency.json'
const out = 'packages/sim/src/maps/arena-nav-areas.json'
const d = JSON.parse(readFileSync(src, 'utf8'))
const data = {
  source: src,
  navMd5: d.navMd5,
  // [id, loX, loY, loZ, hiX, hiY, hiZ, [north ids], [east ids], [south ids], [west ids]]
  areas: d.areas.map((a) => [a.id, ...a.lo, ...a.hi, ...a.connections]),
}
const text = `${JSON.stringify(data)}\n`
if (process.argv.includes('--check')) {
  let cur = ''
  try {
    cur = readFileSync(out, 'utf8')
  } catch {}
  if (cur !== text) {
    console.error(`${out} is stale: run node scripts/gen-nav-areas.mjs`)
    process.exit(1)
  }
} else writeFileSync(out, text)
