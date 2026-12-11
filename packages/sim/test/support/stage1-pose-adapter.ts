import { DT } from '../../src/constants'
import { flinchHoldTicks } from '../../src/game'
import type { PoseResync, PoseRows } from './resync-pose'
import { requireValue } from './require-value'

/** Adapter for the two fixed 10 ms Stage 1 pistol cells, not a general animation port. */
export function stage1PoseAdapter(rows: PoseRows, events: string): PoseResync {
  const damages = [...events.matchAll(/^DUZDMG t=([\d.]+) victim=([12])\b/gm)].map(
    ([, time, ent]) => ({ time: Number(time), ent: Number(ent) }),
  )
  const ages = rows.map((entity) => {
    const result = new Map<number, number>()
    for (let i = 0; i < entity.size; i++) {
      const row = requireValue(entity.get(i), 'entity.get(i)')
      if (row.seq !== 99 && row.seq !== 100) continue
      const prior = entity.get(i - 1)
      let age = 0
      if (prior?.seq === row.seq) {
        const previousAge = requireValue(result.get(i - 1), 'result.get(i - 1)')
        age = previousAge + row.cmdIndex - prior.cmdIndex
      } else {
        // Damage is stamped at command start, while the sidecar uses the command end.
        // Use the event only to validate the sequence transition, not as the pose row key.
        if (
          row.frame !== 0 ||
          !damages.some((d) => d.ent === row.ent && Math.abs(d.time + DT - row.time) < 0.00006)
        ) {
          throw new Error(`unconfirmed flinch onset at ent ${row.ent} row ${i}`)
        }
      }
      if (age >= flinchHoldTicks(row.msec) - 1)
        throw new Error(`unsupported flinch continuation at ent ${row.ent} row ${i}`)
      result.set(i, age)
    }
    return result
  })
  return {
    rows,
    apply(p, row, nextTick) {
      // Match the adapter's actual scope: these captures use static onehanded hitbox grids.
      const weapon = p.guns[p.slot]?.weaponId
      if (weapon !== 'glock18' && weapon !== 'usp')
        throw new Error('path-2 adapter expects Stage 1 pistol aim')
      const [x, y, z] = row.prevGaitOrigin
      p.gait.yaw = row.gaitYaw
      p.gait.yawModifier = row.yawModifier
      p.gait.movement = row.gaitMovement
      p.gait.prevOrigin = [x, y, z - (p.move.ducked ? 18 : 36)]
      p.gait.yawBlendF = row.yawBlend
      p.gait.blend0 = row.blend0
      p.gait.blend1 = row.blend1
      p.gait.gaitseq = row.gaitSeq
      p.gait.airLatch = !p.move.onGround && (row.gaitSeq === 6 || row.gaitSeq === 7)
      // ReGameDLL activity.h ACT_HOP=7, ACT_LEAP=8. The latch can retain a hop/leap gait
      // after activity changes, but the next zero-XY dispatch only protects active hop/leap.
      p.gait.airFlinch = p.gait.airLatch && row.activity !== 7 && row.activity !== 8
      const age = ages[row.ent - 1]?.get(row.row)
      p.painSeq = age !== undefined && (row.seq === 99 || row.seq === 100) ? row.seq : 0
      p.painUntilTick = age === undefined ? 0 : nextTick - 1 - age + flinchHoldTicks(row.msec)
      // Raw pev->frame is retained in the capture. The sim's onehanded aim grid is static,
      // and its animation clock uses local simulation ticks, not the raw rig timestamp.
      p.aimFrame.frame = 0
      p.aimFrame.seq = null
      p.aimFrame.animtime = (nextTick - 1) * DT
    },
  }
}
