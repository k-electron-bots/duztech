#!/usr/bin/env node
// Parses the oracle nav file (committed fixture, ReGameDLL aim_duztec.nav, v5) and writes the weakly connected
// components of its area graph for the replica's routing filter (row 1.223). Source of truth:
// packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav. Run: node scripts/gen-nav-components.mjs
// (add --check to fail when the committed output is stale).
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const src = 'packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav'
const out = 'packages/sim/src/maps/arena-nav-components.json'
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
  const con = []
  for (let d = 0; d < 4; d++) for (let c = u32(); c > 0; c--) con.push(u32())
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
const byId = new Map(areas.map((a) => [a.id, a]))
const und = new Map(areas.map((a) => [a.id, new Set()]))
for (const a of areas)
  for (const j of a.con) {
    if (!byId.has(j)) throw new Error(`area ${a.id} connects to unknown area ${j}`)
    und.get(a.id).add(j)
    und.get(j).add(a.id)
  }
const comp = new Map()
let nc = 0
for (const a of areas) {
  if (comp.has(a.id)) continue
  const st = [a.id]
  comp.set(a.id, nc)
  while (st.length) {
    for (const v of und.get(st.pop())) {
      if (!comp.has(v)) {
        comp.set(v, nc)
        st.push(v)
      }
    }
  }
  nc++
}
const data = {
  source: src,
  navMd5: createHash('md5').update(buf).digest('hex'),
  areaCount: n,
  componentCount: nc,
  // [id, component, loX, loY, loZ, hiX, hiY, hiZ] per area; weak components of the connection graph (any direction).
  areas: areas.map((a) => [a.id, comp.get(a.id), ...a.lo, ...a.hi]),
}
const text = `${JSON.stringify(data)}\n`
if (process.argv.includes('--check')) {
  let cur = ''
  try {
    cur = readFileSync(out, 'utf8')
  } catch {}
  // The committed file is biome-formatted (`npx biome format --write` after generating), so compare parsed content.
  let same = false
  try {
    same = JSON.stringify(JSON.parse(cur)) === JSON.stringify(data)
  } catch {}
  if (!same) {
    console.error(`${out} is stale: run node scripts/gen-nav-components.mjs`)
    process.exit(1)
  }
} else writeFileSync(out, text)
