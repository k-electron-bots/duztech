import type { Vec3 } from './vec'

/**
 * The oracle's own nav file, parsed by code from the committed fixture
 * (test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav, ReGameDLL nav v5, md5
 * 5d6f3432565b025fc53b5d118be31708, 131 areas, docs/oracle-nav-hiding-spots.md).
 * Row 1.228/1.237 family: the sim's generated graph is data-parity with the .nav
 * footprints — a sim node is valid only when it lies inside a .nav area box (small
 * stated tolerance below). Nothing here is hand-set from the map: every number the
 * generator filters by comes out of this parse.
 */

export interface OracleNavArea {
  id: number
  attributes: number
  /** NW corner and SE corner as stored; z is NOT ordered between them. */
  lo: Vec3
  hi: Vec3
  /** NE and SW corner heights (a sloped area's z lives between all four corners). */
  neZ: number
  swZ: number
  /** Area ids this area connects to, any direction. */
  connections: number[]
  place: number
}

/** Lowest and highest floor height of an area over its four stored corners. */
export const areaZLo = (a: OracleNavArea): number => Math.min(a.lo[2], a.hi[2], a.neZ, a.swZ)
export const areaZHi = (a: OracleNavArea): number => Math.max(a.lo[2], a.hi[2], a.neZ, a.swZ)

/**
 * Footprint tolerances (stated, judge-ruled). XY: 25 u is the .nav's own area-grid
 * quantum — every area extent in the committed file is a multiple of 25 u — so a node
 * that close to a box is the same lattice cell the nav generator would have claimed.
 * Z: 4 u of slop around the four-corner height range for float noise in the stored
 * corners (a node standing on an area sits between its corner heights; anything past
 * a few units is a different surface the .nav does not cover). Sensitivity, measured
 * on the pre-fix graph: no node sits at a footprint distance between 24.4 and 28 u,
 * so any tolerance in that gap selects the same node set.
 */
export const NAV_FOOTPRINT_XY = 25
export const NAV_FOOTPRINT_Z = 4

/** True when a feet position lies inside a .nav area box, tolerances above. */
export function insideNavFootprint(areas: OracleNavArea[], p: Vec3): boolean {
  for (const a of areas) {
    if (p[0] < a.lo[0] - NAV_FOOTPRINT_XY || p[0] > a.hi[0] + NAV_FOOTPRINT_XY) continue
    if (p[1] < a.lo[1] - NAV_FOOTPRINT_XY || p[1] > a.hi[1] + NAV_FOOTPRINT_XY) continue
    if (p[2] < areaZLo(a) - NAV_FOOTPRINT_Z || p[2] > areaZHi(a) + NAV_FOOTPRINT_Z) continue
    return true
  }
  return false
}

/** Strict containment (no xy tolerance): the coverage pin counts a node for an area only like this. */
export function strictlyInsideArea(a: OracleNavArea, p: Vec3): boolean {
  return (
    p[0] >= a.lo[0] &&
    p[0] <= a.hi[0] &&
    p[1] >= a.lo[1] &&
    p[1] <= a.hi[1] &&
    p[2] >= areaZLo(a) - NAV_FOOTPRINT_Z &&
    p[2] <= areaZHi(a) + NAV_FOOTPRINT_Z
  )
}

/**
 * Parse a ReGameDLL nav v5 file. Strict: the header must match and the parse must end
 * exactly at the buffer end (the file is the source of truth; a partial parse is a bug).
 */
export function parseOracleNav(bytes: Uint8Array): OracleNavArea[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let o = 0
  const u8 = (): number => dv.getUint8(o++)
  const u16 = (): number => {
    const v = dv.getUint16(o, true)
    o += 2
    return v
  }
  const u32 = (): number => {
    const v = dv.getUint32(o, true)
    o += 4
    return v
  }
  const f32 = (): number => {
    const v = dv.getFloat32(o, true)
    o += 4
    return v
  }
  const skip = (k: number): void => {
    o += k
  }
  const magic = u32()
  const version = u32()
  if (magic !== 0xfeedface || version !== 5)
    throw new Error(`unexpected nav header ${magic.toString(16)} v${version}`)
  u32() // bsp size
  for (let i = u16(); i > 0; i--) skip(u16()) // place names
  const count = u32()
  const areas: OracleNavArea[] = []
  for (let i = 0; i < count; i++) {
    const id = u32()
    const attributes = u8()
    const lo: Vec3 = [f32(), f32(), f32()]
    const hi: Vec3 = [f32(), f32(), f32()]
    const neZ = f32()
    const swZ = f32()
    const connections: number[] = []
    for (let d = 0; d < 4; d++) for (let c = u32(); c > 0; c--) connections.push(u32())
    skip(u8() * 17) // hiding spots: id, position, flags
    skip(u8() * 14) // approach areas
    for (let e = u32(); e > 0; e--) {
      skip(10) // encounter spot: from/to areas, param
      skip(u8() * 5) // spots along the way
    }
    const place = u16()
    areas.push({ id, attributes, lo, hi, neZ, swZ, connections, place })
  }
  if (o !== bytes.length) throw new Error(`nav parse ended at ${o} of ${bytes.length} bytes`)
  return areas
}

/** Weakly connected components of the area connection graph, in first-seen order. */
export function oracleNavComponents(areas: OracleNavArea[]): {
  componentOf: Map<number, number>
  sizes: number[]
} {
  const byId = new Map(areas.map((a) => [a.id, a]))
  const undirected = new Map<number, Set<number>>(areas.map((a) => [a.id, new Set()]))
  for (const a of areas)
    for (const j of a.connections) {
      if (!byId.has(j)) throw new Error(`area ${a.id} connects to unknown area ${j}`)
      ;(undirected.get(a.id) as Set<number>).add(j)
      ;(undirected.get(j) as Set<number>).add(a.id)
    }
  const componentOf = new Map<number, number>()
  const sizes: number[] = []
  for (const a of areas) {
    if (componentOf.has(a.id)) continue
    const id = sizes.length
    const stack = [a.id]
    componentOf.set(a.id, id)
    let size = 0
    while (stack.length) {
      const u = stack.pop() as number
      size++
      for (const v of undirected.get(u) as Set<number>)
        if (!componentOf.has(v)) {
          componentOf.set(v, id)
          stack.push(v)
        }
    }
    sizes.push(size)
  }
  return { componentOf, sizes }
}

/**
 * The generator-facing view of the .nav: which positions may hold a node, which area a
 * node maps to, and which area pairs the .nav itself connects (judge-ruled: a sim link
 * is created only where the .nav connects the areas its endpoints map to; jump/fall
 * links are searched only between kept nodes).
 */
export interface NavFootprint {
  areas: OracleNavArea[]
  /** True when a feet position may hold a sim node (insideNavFootprint). */
  keep(p: Vec3): boolean
  /**
   * The area a kept node maps to: strict containment wins (smallest z overflow, then
   * lowest area id); otherwise the nearest box within the footprint tolerance. -1 when
   * nothing claims the position (caller must have applied keep first).
   */
  areaOf(p: Vec3): number
  /**
   * Every area a kept node can stand for when gating links: any box within the xy
   * tolerance and within NAV_GATE_Z of its four-corner z range. The gate's z slack is
   * one lattice step because the .nav slices stairs into thinner z bands than the sim's
   * 32 u lattice — a stair node physically on a flight can stand one step above the
   * band the .nav drew for it, so link attribution (not validity, which keep owns)
   * looks one step up and down.
   */
  candidatesOf(p: Vec3): number[]
  /** True when the .nav lists a connection between areas a and b (either direction). */
  linked(a: number, b: number): boolean
}

/** Link-attribution z slack: one lattice step, for stair flights the .nav slices thinly. */
export const NAV_GATE_Z = 32

export function navFootprint(areas: OracleNavArea[]): NavFootprint {
  // Undirected on purpose: the .nav's lists say WHICH areas touch or are traversable
  // between; WHO can walk which way is a physics fact the generator's movement
  // simulation already enforces (a drop cannot be walked up, with or without a gate).
  const conn = new Set<string>()
  for (const a of areas)
    for (const j of a.connections) {
      conn.add(`${a.id}>${j}`)
      conn.add(`${j}>${a.id}`)
    }
  const areaOf = (p: Vec3): number => {
    let strict = -1
    let strictDz = Infinity
    let near = -1
    let nearDxy = Infinity
    let nearDz = Infinity
    for (const a of areas) {
      const dx = Math.max(a.lo[0] - p[0], 0, p[0] - a.hi[0])
      const dy = Math.max(a.lo[1] - p[1], 0, p[1] - a.hi[1])
      const dz = Math.max(areaZLo(a) - p[2], 0, p[2] - areaZHi(a))
      if (dx === 0 && dy === 0 && dz <= NAV_FOOTPRINT_Z) {
        if (dz < strictDz || (dz === strictDz && (strict < 0 || a.id < strict))) {
          strict = a.id
          strictDz = dz
        }
        continue
      }
      if (dx > NAV_FOOTPRINT_XY || dy > NAV_FOOTPRINT_XY || dz > NAV_FOOTPRINT_Z) continue
      const dxy = dx * dx + dy * dy
      if (
        dxy < nearDxy ||
        (dxy === nearDxy && (dz < nearDz || (dz === nearDz && (near < 0 || a.id < near))))
      ) {
        near = a.id
        nearDxy = dxy
        nearDz = dz
      }
    }
    return strict >= 0 ? strict : near
  }
  const candidatesOf = (p: Vec3): number[] => {
    const out: number[] = []
    for (const a of areas) {
      const dx = Math.max(a.lo[0] - p[0], 0, p[0] - a.hi[0])
      const dy = Math.max(a.lo[1] - p[1], 0, p[1] - a.hi[1])
      const dz = Math.max(areaZLo(a) - p[2], 0, p[2] - areaZHi(a))
      if (dx <= NAV_FOOTPRINT_XY && dy <= NAV_FOOTPRINT_XY && dz <= NAV_GATE_Z) out.push(a.id)
    }
    return out
  }
  return {
    areas,
    keep: (p) => insideNavFootprint(areas, p),
    areaOf,
    candidatesOf,
    linked: (a, b) => conn.has(`${a}>${b}`),
  }
}
