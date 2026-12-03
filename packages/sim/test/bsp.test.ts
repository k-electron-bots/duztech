import { describe, expect, it } from 'vitest'
import data from '../src/maps/arena-bsp.json'
import boxesJson from '../src/maps/arena-boxes.json'
import { Bsp, CONTENTS_SOLID } from '../src/bsp'
import { Rng } from '../src/rng'

const bsp = new Bsp(data as never)
const boxes = (boxesJson as { boxes: number[][] }).boxes

describe('exact collision hulls', () => {
  it('a standing hull dropped from above the pit lands on the measured floor (z=-64)', () => {
    const h = bsp.hulls[1] as (typeof bsp.hulls)[number]
    const x = -2368
    const y = -416
    const tr = bsp.trace(h, [x, y, 200 + h.offsetZ], [x, y, -300 + h.offsetZ])
    expect(tr.endPos[2] - h.offsetZ).toBeCloseTo(-64, 1)
    expect(tr.normal[2]).toBe(1)
  })
  it('the render hull point contents agree with the boxed geometry away from slanted cells', () => {
    const rng = new Rng(7)
    const h0 = bsp.hulls[0] as (typeof bsp.hulls)[number]
    let agree = 0
    let n = 0
    for (let i = 0; i < 4000; i++) {
      const p: [number, number, number] = [
        -3000 + rng.next() * 2400,
        -1300 + rng.next() * 2400,
        -380 + rng.next() * 820,
      ]
      const inBox = boxes.some(
        (b) =>
          p[0] >= (b[0] as number) &&
          p[0] <= (b[3] as number) &&
          p[1] >= (b[1] as number) &&
          p[1] <= (b[4] as number) &&
          p[2] >= (b[2] as number) &&
          p[2] <= (b[5] as number),
      )
      const solid = bsp.pointContents(h0, p) === CONTENTS_SOLID
      n++
      if (inBox === solid) agree++
    }
    expect(agree / n).toBeGreaterThan(0.995)
  })
})
