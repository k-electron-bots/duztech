import boxesJson from './arena-boxes.json'
import entitiesJson from './arena-entities-full.json'
import { ARMOURY_ITEMS } from '../weapons'
import type { Vec3 } from '../vec'
import { Bsp, type Hull, bspRaycast } from '../bsp'
import bspJson from './arena-bsp.json'
import type { Box, RayWorld } from '../world'

/** Materials by index into `materials`; boxes carry [x0,y0,z0,x1,y1,z1,topMat,sideMat]. */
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
  pickups: MapPickup[]
  bounds: { min: Vec3; max: Vec3 }
  sunColor: [number, number, number]
}

interface RawEntity {
  classname: string
  origin?: string
  item?: string
  _light?: string
}

const parse = (s: string): Vec3 => s.split(' ').map(Number) as Vec3

function drop(bsp: Bsp, p: Vec3): Vec3 {
  // Entity origins are hull centers (standing hull); we use feet. Fall to the floor.
  const h = bsp.hulls[1] as Hull
  const c: Vec3 = [p[0], p[1], p[2] + h.offsetZ]
  const tr = bsp.trace(h, c, [c[0], c[1], c[2] - 2000])
  return [p[0], p[1], tr.endPos[2] - h.offsetZ]
}

export function loadArena(): GameMap {
  const raw = boxesJson as { materials: string[]; boxes: number[][] }
  const boxes: MapBox[] = raw.boxes.map((b) => ({
    box: [b[0], b[1], b[2], b[3], b[4], b[5]] as Box,
    top: b[6] as number,
    side: b[7] as number,
  }))
  const bsp = new Bsp(bspJson as never)
  const world: RayWorld = { raycast: (o, d, m) => bspRaycast(bsp, o, d, m) }
  const ents = entitiesJson as RawEntity[]
  const T: Vec3[] = []
  const CT: Vec3[] = []
  const pickups: MapPickup[] = []
  let sun: [number, number, number] = [1, 1, 0.5]
  for (const e of ents) {
    if (!e.origin) continue
    // Reference layout: Blue (CT) west on info_player_start, Red (T) east on info_player_deathmatch.
    if (e.classname === 'info_player_start') CT.push(drop(bsp, parse(e.origin)))
    else if (e.classname === 'info_player_deathmatch') T.push(drop(bsp, parse(e.origin)))
    else if (e.classname === 'armoury_entity') {
      const weapon = ARMOURY_ITEMS[Number(e.item)]
      if (weapon) pickups.push({ pos: drop(bsp, parse(e.origin)), weapon })
    } else if (e.classname === 'light_environment' && e._light) {
      const [r, g, b] = e._light.split(' ').map(Number)
      sun = [(r as number) / 255, (g as number) / 255, (b as number) / 255]
    }
  }
  return {
    name: 'arena',
    credit:
      'arena by Marcus Kultti (gamebanana.com/mods/94361), CC BY-NC-ND 4.0, rebuilt as blocks',
    materials: raw.materials,
    boxes,
    bsp,
    world,
    spawns: { T, CT },
    pickups,
    bounds: { min: [-3088, -1344, -389], max: [-488, 1152, 449] },
    sunColor: sun,
  }
}
