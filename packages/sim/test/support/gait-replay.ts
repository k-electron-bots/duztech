/**
 * Engine-semantics gait replay: StudioEstimateGait + CalculateYawBlend
 * (player.cpp:9004-9085 and 9124-9179 at ReGameDLL 1f16a7f25c14225931f8df1abc51f68d18ded839,
 * real_t = float). Driven entirely by the rig's own capture: out2 csv origins and view yaw
 * reconstructed as float32 from their 4-decimal prints, seeded either from the rig's own
 * DUZPOSE prints or from the spawn state (m_flGaityaw = 0, m_flYawModifier = 0,
 * m_prevgaitorigin = the rig's pre-teleport origin, player.cpp:5796-5798).
 *
 * Purpose (judge's float32-origin class): if the replay reproduces the rig's DUZPOSE prints,
 * the cell's gait-yaw divergence is MEASURED as float32 origin storage, not a gait-logic
 * difference. Pair by INDEX: a DUZPOSE print at time t pairs with the replay state after
 * stepping the csv row whose time is t (MEASURED on s6-l2: replay post-step row 776 =
 * print at t=207.77 exactly).
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { requireValue } from './require-value'

const FR = Math.fround
const dv = new DataView(new ArrayBuffer(4))
function nextF32(v: number, dir: 1 | -1): number {
  dv.setFloat32(0, v)
  dv.setUint32(0, (dv.getUint32(0) + dir) >>> 0)
  return dv.getFloat32(0)
}
const round4 = (v: number) => Math.round(v * 1e4) / 1e4

/** Recover the engine's float32 value from its 4-decimal csv print: the nearest float32
 * that rounds back to the printed value. Unique when the float32 ulp exceeds 1e-4
 * (origins at |x| >= 1024); nearest-grid otherwise (yaw, z). */
export function reconF32(v: number): number {
  const c = FR(v)
  if (round4(c) === v) return c
  let up = c,
    dn = c
  for (let i = 0; i < 8; i++) {
    up = nextF32(up, 1)
    if (round4(up) === v) return up
    dn = nextF32(dn, -1)
    if (round4(dn) === v) return dn
  }
  return c
}

export interface VictimCsv {
  time: number[]
  ox: number[]
  oy: number[]
  oz: number[]
  yaw: number[]
}

/** out2.csv.gz = the victim (client b) rows, one per tick, index = row. */
export function loadVictimCsv(path: string): VictimCsv {
  const lines = gunzipSync(readFileSync(path)).toString().trim().split('\n')
  const out: VictimCsv = { time: [], ox: [], oy: [], oz: [], yaw: [] }
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(',')
    out.time.push(Number(c[2]))
    out.ox.push(reconF32(Number(c[3])))
    out.oy.push(reconF32(Number(c[4])))
    out.oz.push(reconF32(Number(c[5])))
    out.yaw.push(reconF32(Number(c[10])))
  }
  return out
}

export interface RigPrint {
  t: number
  gy: number
  ym: number
  b0: number
  b1: number
  seq: number
  gaitseq: number
  vyaw: number
}

/** Victim DUZPOSE prints from a cell's events file, in time order. */
export function loadVictimPrints(eventsPath: string): RigPrint[] {
  const out: RigPrint[] = []
  for (const line of readFileSync(eventsPath, 'utf8').split('\n')) {
    if (!line.startsWith('DUZPOSE ') || !line.includes(' victim ')) continue
    const num = (re: RegExp) => Number(requireValue(re.exec(line), 're.exec(line)')[1])
    out.push({
      t: num(/t=(\S+)/),
      gy: num(/gaityaw=(\S+)/),
      ym: num(/yawmod=(\S+)/),
      b0: num(/blend0=(\S+)/),
      b1: num(/blend1=(\S+)/),
      seq: num(/seq=(\S+)/),
      gaitseq: num(/gaitseq=(\S+)/),
      vyaw: num(/ang=[^,]+,([^,]+),/),
    })
  }
  return out
}

export interface EngGait {
  gy: number
  ym: number
  movement: number
  b0: number
  px: number
  py: number
  pz: number
}

/** One engine gait frame: StudioEstimateGait then CalculateYawBlend, float32 member storage. */
export function engGaitStep(
  st: EngGait,
  ox: number,
  oy: number,
  oz: number,
  vyaw: number,
  dt: number,
): void {
  let dx = ox - st.px
  let dy = oy - st.py
  const dz = oz - st.pz
  st.px = ox
  st.py = oy
  st.pz = oz
  st.movement = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (st.movement / dt < 5) {
    st.movement = 0
    dx = 0
    dy = 0
  }
  if (dx === 0 && dy === 0) {
    let diff = vyaw - st.gy
    let flYaw = diff % 360
    diff = diff - Math.trunc(diff / 360) * 360
    if (diff > 180) diff -= 360
    if (diff < -180) diff += 360
    if (flYaw < -180) flYaw += 360
    else if (flYaw > 180) flYaw -= 360
    if (flYaw > -5 && flYaw < 5) st.ym = 0.05
    if (flYaw < -90 || flYaw > 90) st.ym = 3.5
    if (dt < 0.25) diff = FR(diff * FR(dt * st.ym))
    else diff = FR(diff * dt)
    if (Math.abs(diff) < 0.1) diff = 0
    st.gy = FR(st.gy + diff)
    st.gy = FR(st.gy - Math.trunc(st.gy / 360) * 360)
    st.movement = 0
  } else {
    st.gy = FR((FR(Math.atan2(FR(dy), FR(dx))) * 180) / Math.PI)
    if (st.gy > 180) st.gy = 180
    if (st.gy < -180) st.gy = -180
  }
  // CalculateYawBlend (player.cpp:9124-9179): the +-120 flip mutates m_flGaityaw.
  let flYaw = (vyaw - st.gy) % 360
  if (flYaw < -180) flYaw += 360
  else if (flYaw > 180) flYaw -= 360
  if (st.movement !== 0) {
    if (flYaw > 120) {
      st.gy = FR(st.gy - 180)
      st.movement = -st.movement
      flYaw -= 180
    } else if (flYaw < -120) {
      st.gy = FR(st.gy + 180)
      st.movement = -st.movement
      flYaw += 180
    }
  }
  flYaw = (flYaw / 90) * 128 + 127
  if (flYaw > 255) flYaw = 255
  else if (flYaw < 0) flYaw = 0
  st.b0 = Math.trunc(255 - flYaw)
}

/** Rig pre-teleport origins (DUZPOSE0 preteleport_org, MEASURED by path 2 on cs.so d78076de,
 * Dec 7; same table as test/support/diffloop.ts). Victim = ent 2. */
export const PRE_TELEPORT_VICTIM: [number, number, number] = [-2368, -416, -27.9688]

export function spawnSeed(): EngGait & { fromRow: number } {
  return {
    gy: 0,
    ym: 0,
    movement: 0,
    b0: 0,
    px: reconF32(PRE_TELEPORT_VICTIM[0]),
    py: reconF32(PRE_TELEPORT_VICTIM[1]),
    pz: reconF32(PRE_TELEPORT_VICTIM[2]),
    fromRow: 0,
  }
}

export interface PrintCheck {
  row: number
  t: number
  rigGy: number
  gy: number
  dgy: number
  rigYm: number
  ym: number
  rigB0: number
  b0: number
  ok: boolean
}

/** Replay from the seed across the csv; compare the state at each rig print's row. */
export function replayVictim(
  csv: VictimCsv,
  prints: RigPrint[],
  seed: EngGait & { fromRow: number },
): PrintCheck[] {
  const st: EngGait = {
    gy: seed.gy,
    ym: seed.ym,
    movement: seed.movement,
    b0: seed.b0,
    px: seed.px,
    py: seed.py,
    pz: seed.pz,
  }
  const checks: PrintCheck[] = []
  let pi = 0
  for (let k = seed.fromRow; k < csv.time.length && pi < prints.length; k++) {
    engGaitStep(st, csv.ox[k], csv.oy[k], csv.oz[k], csv.yaw[k], 0.01)
    const p = prints[pi]
    const rowForPrint = Math.round((p.t - csv.time[0]) / 0.01)
    if (k === rowForPrint) {
      const dgy = st.gy - p.gy
      checks.push({
        row: k + 1, // anchor-table row convention: csv row = (print_t - t0) * 100 + 1
        t: p.t,
        rigGy: p.gy,
        gy: st.gy,
        dgy,
        rigYm: p.ym,
        ym: st.ym,
        rigB0: p.b0,
        b0: st.b0,
        ok: Math.abs(dgy) <= 1e-3 && st.ym === p.ym && Math.abs(st.b0 - p.b0) <= 1,
      })
      pi++
    }
  }
  return checks
}
