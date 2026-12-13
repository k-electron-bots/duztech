import boxesJson from './arena-boxes.json'
import hidingSpotsJson from './arena-hiding-spots.json'
import navAreasJson from './arena-nav-areas.json'
import entitiesJson from './arena-entities-full.json'
import { ARMOURY_ITEMS } from '../weapons'
import type { Vec3 } from '../vec'
import { Bsp, CONTENTS_SOLID, type Hull, bspRaycast } from '../bsp'
import { type Material, materialOfTexture } from '../penetration'
import renderJson from './arena-render.json'
import bspJson from './arena-bsp.json'
import type { Box, RayWorld, SurfaceHit } from '../world'

/** Materials by index into `materials`; boxes carry [x0,y0,z0,x1,y1,z1,topMat,sideMat]. */
export interface NavAreaDef {
  id: number
  lo: Vec3
  hi: Vec3
  /** Connected area ids per direction: north, east, south, west (the source's NavDirType order). */
  conns: number[][]
}

export interface MapBox {
  box: Box
  top: number
  side: number
}

export interface MapPickup {
  pos: Vec3
  weapon: string
}

export interface GameMap {
  name: string
  credit: string
  materials: string[]
  boxes: MapBox[]
  bsp: Bsp
  world: RayWorld
  spawns: { T: Vec3[]; CT: Vec3[] }
  /**
   * Where a respawn actually places the player (feet): entity origin + (0,0,1) (player.cpp:6231), origin = hull centre,
   * so feet = entity z + 1 - 36. T spawns sit ~25u above the floor, CT ~29u: the player falls after every respawn
   * (oracle: plateau-lip/lip-void-west-restart rows 429-452, docs/roundtime-spawns-oracle.md). `spawns` stays the
   * floor-dropped list (nav seeds only; spawn validity and telefrag test this airborne list, row 1.218).
   * Index-parallel to `spawns`.
   */
  spawnAir: { T: Vec3[]; CT: Vec3[] }
  /** Per-spawn facing from the entity's angles ("pitch yaw roll"), index-parallel to spawns (row 1.123). */
  spawnYaw: { T: number[]; CT: number[] }
  pickups: MapPickup[]
  /** Nav hiding spots (the .nav hiding-spot lists, loaded from the rig export by scripts/gen-hiding-spots.mjs). */
  hidingSpots: Vec3[]
  /** The nav area id each hiding spot belongs to, index-parallel to hidingSpots. */
  hidingSpotAreas: number[]
  /** The oracle nav's areas (extents and the four connection lists), scripts/gen-nav-areas.mjs: the retreat-spot search walks these. */
  navAreas: NavAreaDef[]
  bounds: { min: Vec3; max: Vec3 }
  sunColor: [number, number, number]
}

/** Spawn facing = the entity's angles yaw component ("pitch yaw roll"); missing angles mean yaw 0 (row 1.123). */
export const spawnYawOf = (angles?: string): number => Number(angles?.split(' ')[1] ?? 0)

interface RawEntity {
  classname: string
  origin?: string
  angles?: string
  item?: string
  _light?: string
}

const parse = (s: string): Vec3 => s.split(' ').map(Number) as Vec3

/** Respawn feet position: entity origin + (0,0,1) is the hull centre, feet = centre - 36 (player.cpp:6231). */
function airborne(p: Vec3): Vec3 {
  return [p[0], p[1], p[2] + 1 - 36]
}

function drop(bsp: Bsp, p: Vec3): Vec3 {
  // Entity origins are hull centers (standing hull); we use feet. Fall to the floor.
  const h = bsp.hulls[1] as Hull
  const c: Vec3 = [p[0], p[1], p[2] + h.offsetZ]
  const tr = bsp.trace(h, c, [c[0], c[1], c[2] - 2000])
  return [p[0], p[1], tr.endPos[2] - h.offsetZ]
}

interface Poly {
  tex: string
  n: Vec3
  d: number
  lo: Vec3
  hi: Vec3
}

let polyIndex: Poly[] | null = null
function polys(): Poly[] {
  if (polyIndex) return polyIndex
  const raw = (renderJson as unknown as { polys: { t: string; v: number[][] }[] }).polys
  polyIndex = []
  for (const p of raw) {
    const [a, b, c] = p.v as [number[], number[], number[]]
    const u = [
      (b[0] as number) - (a[0] as number),
      (b[1] as number) - (a[1] as number),
      (b[2] as number) - (a[2] as number),
    ]
    const v = [
      (c[0] as number) - (a[0] as number),
      (c[1] as number) - (a[1] as number),
      (c[2] as number) - (a[2] as number),
    ]
    const n = [
      (u[1] as number) * (v[2] as number) - (u[2] as number) * (v[1] as number),
      (u[2] as number) * (v[0] as number) - (u[0] as number) * (v[2] as number),
      (u[0] as number) * (v[1] as number) - (u[1] as number) * (v[0] as number),
    ]
    const len = Math.hypot(n[0] as number, n[1] as number, n[2] as number)
    if (len < 1e-9) continue
    const nn: Vec3 = [(n[0] as number) / len, (n[1] as number) / len, (n[2] as number) / len]
    const lo: Vec3 = [Infinity, Infinity, Infinity]
    const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
    for (const q of p.v)
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i] as number, q[i] as number)
        hi[i] = Math.max(hi[i] as number, q[i] as number)
      }
    polyIndex.push({
      tex: p.t,
      n: nn,
      d: nn[0] * (a[0] as number) + nn[1] * (a[1] as number) + nn[2] * (a[2] as number),
      lo,
      hi,
    })
  }
  return polyIndex
}

/** Texture of the render face a trace hit: same plane (within 1u), facing the ray, point inside the face's bounds. */
export function surfaceTexture(point: Vec3, normal: Vec3): string | null {
  for (const p of polys()) {
    if (Math.abs(p.n[0] * normal[0] + p.n[1] * normal[1] + p.n[2] * normal[2]) < 0.99) continue
    if (Math.abs(p.n[0] * point[0] + p.n[1] * point[1] + p.n[2] * point[2] - p.d) > 1) continue
    let inside = true
    for (let i = 0; i < 3; i++)
      if (
        (point[i] as number) < (p.lo[i] as number) - 1 ||
        (point[i] as number) > (p.hi[i] as number) + 1
      )
        inside = false
    if (inside) return p.tex
  }
  return null
}

const BSP_INSET = 0.03125

function bspSurface(bsp: Bsp, o: Vec3, d: Vec3, maxDist: number): SurfaceHit | null {
  const end: Vec3 = [o[0] + d[0] * maxDist, o[1] + d[1] * maxDist, o[2] + d[2] * maxDist]
  const tr = bsp.trace(bsp.hulls[0] as Hull, o, end)
  if (tr.fraction >= 1) return null
  const tex = surfaceTexture(tr.endPos, tr.normal)
  const material: Material = tex ? materialOfTexture(tex) : 'concrete'
  return { dist: tr.fraction * maxDist, material, inset: BSP_INSET }
}

export function loadArena(): GameMap {
  const raw = boxesJson as { materials: string[]; boxes: number[][] }
  const boxes: MapBox[] = raw.boxes.map((b) => ({
    box: [b[0], b[1], b[2], b[3], b[4], b[5]] as Box,
    top: b[6] as number,
    side: b[7] as number,
  }))
  const bsp = new Bsp(bspJson as never)
  const world: RayWorld = {
    raycast: (o, d, m) => bspRaycast(bsp, o, d, m),
    surface: (o, d, m) => bspSurface(bsp, o, d, m),
    inside: (p) => bsp.pointContents(bsp.hulls[0] as Hull, p) === CONTENTS_SOLID,
  }
  const ents = entitiesJson as RawEntity[]
  const T: Vec3[] = []
  const CT: Vec3[] = []
  const yawT: number[] = []
  const yawCT: number[] = []
  const airT: Vec3[] = []
  const airCT: Vec3[] = []

  const pickups: MapPickup[] = []
  let sun: [number, number, number] = [1, 1, 0.5]
  for (const e of ents) {
    if (!e.origin) continue
    // Reference layout: Blue (CT) west on info_player_start, Red (T) east on info_player_deathmatch.
    if (e.classname === 'info_player_start') {
      CT.push(drop(bsp, parse(e.origin)))
      airCT.push(airborne(parse(e.origin)))
      yawCT.push(spawnYawOf(e.angles))
    } else if (e.classname === 'info_player_deathmatch') {
      T.push(drop(bsp, parse(e.origin)))
      airT.push(airborne(parse(e.origin)))
      yawT.push(spawnYawOf(e.angles))
    } else if (e.classname === 'armoury_entity') {
      const weapon = ARMOURY_ITEMS[Number(e.item)]
      if (weapon) pickups.push({ pos: drop(bsp, parse(e.origin)), weapon })
    } else if (e.classname === 'light_environment' && e._light) {
      const [r, g, b] = e._light.split(' ').map(Number)
      sun = [(r as number) / 255, (g as number) / 255, (b as number) / 255]
    }
  }
  return {
    name: 'arena',
    credit: 'arena geometry by Marcus Kultti, CC BY-NC-ND 4.0',
    materials: raw.materials,
    boxes,
    bsp,
    world,
    spawns: { T, CT },
    spawnAir: { T: airT, CT: airCT },
    spawnYaw: { T: yawT, CT: yawCT },
    pickups,
    // The nav file's hiding spots (rig export, scripts/gen-hiding-spots.mjs): FindNearbyRetreatSpot reads these.
    hidingSpots: hidingSpotsJson.spots.map((s) => [s[0], s[1], s[2]] as Vec3),
    hidingSpotAreas: hidingSpotsJson.spots.map((s) => s[4] as number),
    navAreas: navAreasJson.areas.map((a) => ({
      id: a[0] as number,
      lo: [a[1], a[2], a[3]] as Vec3,
      hi: [a[4], a[5], a[6]] as Vec3,
      conns: [a[7], a[8], a[9], a[10]] as number[][],
    })),
    bounds: { min: [-3088, -1344, -389], max: [-488, 1152, 449] },
    sunColor: sun,
  }
}
