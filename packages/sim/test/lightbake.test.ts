import boxesData from '../src/maps/arena-boxes.json'
import { describe, expect, it } from 'vitest'
import {
  AMBIENT_DOWN,
  AMBIENT_SIDE_UP,
  LIT_PEAK,
  LUXEL,
  SUN_DIRECT,
  bakedLight,
  luxelCenter,
  sunVisible,
} from '../src/lightbake'

describe('own sun bake (row 1.65, #336)', () => {
  it('constants are pinned to the column A numbers and add up to the measured peak', () => {
    expect(AMBIENT_SIDE_UP + SUN_DIRECT).toBe(LIT_PEAK)
    expect(AMBIENT_DOWN).toBe(95)
  })
  it('a floor in the open reads ambient only (horizontal sun grazes it, n.toSun = 0)', () => {
    expect(bakedLight([-1800, -900, -64], [0, 0, 1])).toBe(AMBIENT_SIDE_UP)
  })
  it('east-facing and down-facing faces get no direct sun', () => {
    expect(bakedLight([-1800, -900, 100], [1, 0, 0])).toBe(AMBIENT_SIDE_UP)
    expect(bakedLight([-1800, -900, 100], [0, 0, -1])).toBe(AMBIENT_DOWN)
  })
  it('west faces of arena boxes split into lit (peak) and shaded (ambient) luxels, never in between', () => {
    const boxes = (boxesData as { boxes: number[][] }).boxes
    const seen = new Set<number>()
    for (const b of boxes) {
      const p: [number, number, number] = [
        (b[0] as number) - 0.01,
        ((b[1] as number) + (b[4] as number)) / 2,
        ((b[2] as number) + (b[5] as number)) / 2,
      ]
      seen.add(bakedLight(p, [-1, 0, 0]))
    }
    expect([...seen].every((v) => v === AMBIENT_SIDE_UP || v === LIT_PEAK)).toBe(true)
  })
  it('a point east of a solid box that faces the sun is in its shadow', () => {
    const open = [-2000, 0, 5000] as [number, number, number] // far above the arena: nothing to the west
    expect(sunVisible(open, [-1, 0, 0])).toBe(true)
    const behind = [-2100, -496, 0] as [number, number, number] // just east of statue AzStatA (x -2272..-2176, y -544..-448, z -64..32)
    expect(sunVisible(behind, [1, 0, 0])).toBe(false)
  })
  it('luxels are 16u cells in the face plane and snapping is deterministic', () => {
    const c = luxelCenter([-1801, -901, 5], [0, 0, 1])
    expect(c[2]).toBe(5)
    expect((((c[0] + LUXEL / 2) % LUXEL) + LUXEL) % LUXEL).toBe(0)
    expect(luxelCenter(c, [0, 0, 1])).toEqual(c)
  })
})
