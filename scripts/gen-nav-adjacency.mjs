#!/usr/bin/env node
// Parses the oracle nav file (committed fixture, ReGameDLL aim_duztec.nav, v5) and writes each area's extents and its
// connections per direction (0 north, 1 east, 2 south, 3 west, the source's NavDirType order). Source of truth:
// packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav. Run: node scripts/gen-nav-adjacency.mjs
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const src = 'packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav'
const out = 'packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.adjacency.json'
const buf = readFileSync(src)
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
let o = 0
const u8 = () => dv.getUint8(o++)
const u16 = () => {
  const v = dv.getUint16(o, true)
  o += 2
  return v
}
const skip = (k) => {
  o += k
}
const u32 = () => {
  const v = dv.getUint32(o, true)
  o += 4
  return v
}
const f32 = () => {
  const v = dv.getFloat32(o, true)
  o += 4
  return v
}
const magic = u32()
const version = u32()
if (magic !== 0xfeedface || version !== 5)
  throw new Error(`unexpected nav header ${magic.toString(16)} v${version}`)
u32() // bsp size
for (let i = u16(); i > 0; i--) skip(u16()) // place names
const n = u32()
const areas = []
for (let i = 0; i < n; i++) {
  const id = u32()
  const attr = u8()
  const lo = [f32(), f32(), f32()]
  const hi = [f32(), f32(), f32()]
  const neZ = f32()
  const swZ = f32()
  const con = [[], [], [], []]
  for (let d = 0; d < 4; d++) for (let c = u32(); c > 0; c--) con[d].push(u32())
  skip(u8() * 17) // hiding spots: id, pos, flags
  skip(u8() * 14) // approach areas
  for (let e = u32(); e > 0; e--) {
    skip(10)
    skip(u8() * 5)
  }
  u16() // place
  areas.push({ id, attr, lo, hi, neZ, swZ, con })
}
if (o !== buf.length) throw new Error(`nav parse ended at ${o} of ${buf.length} bytes`)
const ids = new Set(areas.map((a) => a.id))
for (const a of areas)
  for (const d of a.con)
    for (const j of d)
      if (!ids.has(j)) throw new Error(`area ${a.id} connects to unknown area ${j}`)
const data = {
  source: src,
  navMd5: createHash('md5').update(buf).digest('hex'),
  areaCount: n,
  directions: ['north', 'east', 'south', 'west'],
  // per area: id, attribute flags, extents lo/hi (world units), neZ/swZ corner heights, connections[direction] = neighbour ids
  areas: areas.map((a) => ({
    id: a.id,
    attr: a.attr,
    lo: a.lo,
    hi: a.hi,
    neZ: a.neZ,
    swZ: a.swZ,
    connections: a.con,
  })),
}
writeFileSync(out, `${JSON.stringify(data)}\n`)
console.log(
  `wrote ${out}: ${n} areas, ${areas.reduce((t, a) => t + a.con.flat().length, 0)} directed connections`,
)
