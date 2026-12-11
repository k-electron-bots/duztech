import type { Csv } from './divergence'
import { requireValue } from './require-value'

// s7-l4 probe companions (1.344 v2, judge-approved schema with the gait_order_at_shot
// amendment, reconciled to the fields the read-only DUZFBV/DUZGORD prints emit). The v1
// end-of-command sidecar (resync-pose.ts) is untouched; these parse the two companion CSVs
// derived from the raw print log (<id>-r1.order.txt, committed alongside).

// Companion A: exact at-shot FireBullets3 victim pose at the trace call.
export const FIREPOSE_CSV_HEADER =
  'shot,ent,time,att_row,out_row,cmd_index,gait_order_at_shot,msec,origin_x,origin_y,origin_z,gait_yaw,yaw_blend,blend0,blend1,pen'

export interface FirePoseRow {
  shot: number
  ent: 2
  time: number
  /** Attacker out.csv row counter at the trace call (in-command clock row). */
  attRow: number
  /** Victim out.csv row counter at the trace call; the phase discriminator key. */
  outRow: number
  cmdIndex: number
  /** Global gait-update order counter value at the trace call (shares the Companion B
   * counter domain): the mechanical discriminator against victim updates keyed to
   * outRow + 1. */
  gaitOrderAtShot: number
  msec: number
  origin: [number, number, number]
  gaitYaw: number
  yawBlend: number
  blend0: number
  blend1: number
  pen: number
}

// Companion B: per-entity gait-update ordering record, scoped window, both entities.
// phase 0 = PRE (before StudioProcessGait), 1 = POST. order shares the Companion A
// counter domain, so it is strictly increasing, not consecutive (shots sit in the gaps).
export const GAITORDER_CSV_HEADER =
  'order,ent,time,out_row,cmd_index,phase,gait_yaw,yaw_modifier,gait_movement,prev_gait_x,prev_gait_y,prev_gait_z,yaw_blend,blend0,gait_seq'

export interface GaitOrderRow {
  order: number
  ent: 1 | 2
  time: number
  outRow: number
  cmdIndex: number
  phase: 0 | 1
  gaitYaw: number
  yawModifier: number
  gaitMovement: number
  prevGaitOrigin: [number, number, number]
  yawBlend: number
  blend0: number
  gaitSeq: number
}

const uint = (n: number, max = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(n) && n >= 0 && n <= max
const isTimingMatch = (a: number | undefined, b: number): boolean =>
  a !== undefined && Math.abs(a - b) <= 0.00006 // four-decimal out.csv rounding
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

const fields = (name: string, expected: string, text: string): string[][] => {
  const [head, ...lines] = text.trimEnd().split(/\r?\n/)
  if (head !== expected) throw new Error(`unexpected ${name} CSV header`)
  return lines.map((line, i) => {
    const f = line.split(',')
    if (
      f.length !== expected.split(',').length ||
      f.some((s) => !decimal.test(s) || !Number.isFinite(Number(s)))
    )
      throw new Error(`${name} CSV line ${i + 2}: invalid fields`)
    return f
  })
}

/** Key a companion row to an entity's out.csv rows: the counter must exist, and the
 * in-command event clock must land on the keyed row's end-of-command sample or its
 * predecessor's (the shot or update fires inside the command that ends at the printed
 * time). */
const align = (
  bad: (why: string) => never,
  rig: Csv,
  outRow: number,
  cmdIndex: number,
  time: number,
): void => {
  const keys = ['row', 'time', 'msec'].map((k) => rig.header.indexOf(k))
  if (keys.some((i) => i < 0)) throw new Error('out.csv lacks companion row keys')
  const [r, t, m] = keys as [number, number, number]
  const out = rig.rows[outRow]
  if (!out || out[r] !== outRow || out[m] !== 10 || cmdIndex !== outRow)
    bad('does not align to out.csv')
  const prev = rig.rows[outRow - 1]
  if (!isTimingMatch(out[t], time) && !(prev && isTimingMatch(prev[t], time)))
    bad('event clock off the keyed command')
}

export function parseFirePoseRows(text: string, victimOut: Csv): readonly FirePoseRow[] {
  const rows: FirePoseRow[] = []
  let lastOrder = -1
  for (const [i, f] of fields('firepose', FIREPOSE_CSV_HEADER, text).entries()) {
    const bad = (why: string): never => {
      throw new Error(`firepose CSV line ${i + 2}: ${why}`)
    }
    const n = f.map(Number)
    const [
      shot,
      ent,
      time,
      attRow,
      outRow,
      cmdIndex,
      gaitOrderAtShot,
      msec,
      ox,
      oy,
      oz,
      gaitYaw,
      yawBlend,
      blend0,
      blend1,
      pen,
    ] = n as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    if (shot !== i || ent !== 2 || msec !== 10) bad('invalid shot/entity/msec key')
    if (!uint(attRow) || !uint(gaitOrderAtShot) || gaitOrderAtShot <= lastOrder)
      bad('invalid attacker row or non-monotonic gait order')
    lastOrder = gaitOrderAtShot
    if (!uint(blend0, 255) || !uint(blend1, 255) || yawBlend < 0 || yawBlend > 255 || !uint(pen))
      bad('invalid pose values')
    align(bad, victimOut, outRow, cmdIndex, time)
    rows.push({
      shot,
      ent: 2,
      time,
      attRow,
      outRow,
      cmdIndex,
      gaitOrderAtShot,
      msec,
      origin: [ox, oy, oz],
      gaitYaw,
      yawBlend,
      blend0,
      blend1,
      pen,
    })
  }
  return rows
}

/** window: the authorized [first, last] out_row bounds of the scoped ordering record. */
export function parseGaitOrderRows(
  text: string,
  rig: readonly [Csv, Csv],
  window: readonly [number, number],
): readonly GaitOrderRow[] {
  const rows: GaitOrderRow[] = []
  let lastOrder = -1
  let lastTime = -Infinity
  for (const [i, f] of fields('gaitorder', GAITORDER_CSV_HEADER, text).entries()) {
    const bad = (why: string): never => {
      throw new Error(`gaitorder CSV line ${i + 2}: ${why}`)
    }
    const n = f.map(Number)
    const [
      order,
      ent,
      time,
      outRow,
      cmdIndex,
      phase,
      gaitYaw,
      yawModifier,
      gaitMovement,
      px,
      py,
      pz,
      yawBlend,
      blend0,
      gaitSeq,
    ] = n as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    if (!uint(order) || order <= lastOrder || (ent !== 1 && ent !== 2))
      bad('invalid order/entity key')
    lastOrder = order
    const entity: 1 | 2 = ent === 1 ? 1 : 2
    if (phase !== 0 && phase !== 1) bad('invalid phase')
    const ph: 0 | 1 = phase === 0 ? 0 : 1
    if (outRow < window[0] || outRow > window[1]) bad('outside the authorized window')
    if (!uint(blend0, 255) || yawBlend < 0 || yawBlend > 255 || !uint(gaitSeq) || gaitMovement < 0)
      bad('invalid gait values')
    if (time < lastTime) bad('non-monotonic engine clock')
    lastTime = time
    align(bad, requireValue(rig[entity - 1], 'rig[entity - 1]'), outRow, cmdIndex, time)
    rows.push({
      order,
      ent: entity,
      time,
      outRow,
      cmdIndex,
      phase: ph,
      gaitYaw,
      yawModifier,
      gaitMovement,
      prevGaitOrigin: [px, py, pz],
      yawBlend,
      blend0,
      gaitSeq,
    })
  }
  return rows
}
