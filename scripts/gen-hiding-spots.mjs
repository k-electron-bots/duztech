#!/usr/bin/env node
// Converts the rig export of the arena's nav hiding spots (committed oracle fixture) into the replica's data file.
// Source of truth: packages/sim/test/fixtures/oracle/nav-hiding-spots/nav-hiding-spots.json (aim_duztec.nav, md5 recorded
// in the fixture). Run: node scripts/gen-hiding-spots.mjs   (add --check to fail when the committed output is stale).
import { readFileSync, writeFileSync } from 'node:fs'

const src = 'packages/sim/test/fixtures/oracle/nav-hiding-spots/nav-hiding-spots.json'
const out = 'packages/sim/src/maps/arena-hiding-spots.json'
const d = JSON.parse(readFileSync(src, 'utf8'))
const data = {
  source: `rig nav export ${src}`,
  navMd5: d.nav_md5,
  count: d.spots_list.length,
  flags: d.flags,
  // [x, y, z, flags, areaId] per spot, in the export's order (the order the source's area walk lists them within an area).
  spots: d.spots_list.map((s) => [s.pos[0], s.pos[1], s.pos[2], s.flags, s.area]),
}
const text = `${JSON.stringify(data)}\n`
if (process.argv.includes('--check')) {
  let cur = ''
  try {
    cur = readFileSync(out, 'utf8')
  } catch {}
  if (cur !== text) {
    console.error(`${out} is stale: run node scripts/gen-hiding-spots.mjs`)
    process.exit(1)
  }
} else writeFileSync(out, text)
