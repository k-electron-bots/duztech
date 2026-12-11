import type { Player } from '../../src/game'
import type { Csv } from './divergence'
import { requireValue } from './require-value'

// Per-entity state at the same end-of-command sample as out.csv, before the next command.
// Stage 1 path 2 uses only the fixed 10 ms streams: one consumed command per captured row.
export const POSE_CSV_HEADER =
  'row,ent,cmd_index,time,msec,gait_yaw,yaw_modifier,gait_movement,prev_gait_x,prev_gait_y,prev_gait_z,yaw_blend,blend0,blend1,gait_seq,seq,frame,anim_time,sequence_finished,activity'

export interface PoseRow {
  row: number
  ent: 1 | 2
  cmdIndex: number
  time: number
  msec: number
  gaitYaw: number
  yawModifier: number
  gaitMovement: number
  /** Reference hull-center coordinates, not sim feet coordinates. */
  prevGaitOrigin: [number, number, number]
  yawBlend: number
  blend0: number
  blend1: number
  gaitSeq: number
  seq: number
  frame: number
  animTime: number
  sequenceFinished: boolean
  activity: number
}

export type PoseRows = readonly [ReadonlyMap<number, PoseRow>, ReadonlyMap<number, PoseRow>]
const width = POSE_CSV_HEADER.split(',').length
const uint = (n: number, max = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(n) && n >= 0 && n <= max
const isTimingMatch = (a: number | undefined, b: number): boolean =>
  a !== undefined && Math.abs(a - b) <= 0.00006 // four-decimal out.csv rounding
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/

export function parsePoseRows(text: string, rig: readonly [Csv, Csv]): PoseRows {
  const [header, ...lines] = text.trimEnd().split(/\r?\n/)
  if (header !== POSE_CSV_HEADER) throw new Error('unexpected path-2 pose CSV header')
  const byEntity = [new Map<number, PoseRow>(), new Map<number, PoseRow>()] as const
  const keys = rig.map(({ header: h }) => ['row', 'ent', 'time', 'msec'].map((k) => h.indexOf(k)))
  if (keys.some((k) => k.some((i) => i < 0))) throw new Error('out.csv lacks path-2 row keys')
  for (const [i, line] of lines.entries()) {
    const fields = line.split(',')
    const bad = (why: string): never => {
      throw new Error(`path-2 pose CSV line ${i + 2}: ${why}`)
    }
    if (
      fields.length !== width ||
      fields.some((s) => !decimal.test(s) || !Number.isFinite(Number(s)))
    )
      bad('invalid fields')
    const [
      row,
      ent,
      cmdIndex,
      time,
      msec,
      gaitYaw,
      yawModifier,
      gaitMovement,
      x,
      y,
      z,
      yawBlend,
      blend0,
      blend1,
      gaitSeq,
      seq,
      frame,
      animTime,
      finished,
      activity,
    ] = fields.map(Number) as [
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
      number,
      number,
      number,
      number,
    ]
    if ((ent !== 1 && ent !== 2) || !uint(row) || cmdIndex !== row || msec !== 10)
      bad('invalid entity/row/command key')
    if (
      !uint(blend0, 255) ||
      !uint(blend1, 255) ||
      yawBlend < 0 ||
      yawBlend > 255 ||
      !uint(gaitSeq) ||
      !uint(seq) ||
      (finished !== 0 && finished !== 1) ||
      !Number.isInteger(activity)
    )
      bad('invalid pose values')
    const entity = ent === 1 ? 1 : 2
    const idx = entity === 1 ? 0 : 1
    const out = rig[idx].rows[row]
    const [r, e, t, m] = keys[idx] as [number, number, number, number]
    if (!out || out[r] !== row || out[e] !== ent || out[m] !== msec || !isTimingMatch(out[t], time))
      bad('does not align to out.csv')
    if (byEntity[idx].has(row)) bad('duplicate entity/row')
    byEntity[idx].set(row, {
      row,
      ent: entity,
      cmdIndex,
      time,
      msec,
      gaitYaw,
      yawModifier,
      gaitMovement,
      prevGaitOrigin: [x, y, z],
      yawBlend,
      blend0,
      blend1,
      gaitSeq,
      seq,
      frame,
      animTime,
      sequenceFinished: finished === 1,
      activity,
    })
  }
  if (byEntity.some((rows, idx) => rows.size !== requireValue(rig[idx], 'rig[idx]').rows.length))
    throw new Error('incomplete path-2 pose CSV coverage')
  return byEntity
}

/** No adapter is supplied for the pending capture. The caller must map all continuation state
 * from a validated row and surrounding command history before opting in. In particular the
 * rig's anim clock and flinch frame are not sim deadlines and a single frame cannot give age. */
export interface PoseResync {
  rows: PoseRows
  apply: (p: Player, row: PoseRow, nextTick: number) => void
}
