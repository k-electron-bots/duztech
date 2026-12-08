import { describe, expect, it } from 'vitest'
import {
  BARS,
  type Csv,
  compare,
  conditionMismatch,
  type Ev,
  parseCsv,
  textLine,
} from './support/divergence'

// Self-tests of the compare tool (test/support/divergence.ts). The tool must be proven before any real report is read.
const HEADER = [
  'row',
  'ent',
  'time',
  'ox',
  'oy',
  'oz',
  'vx',
  'vy',
  'vz',
  'pitch',
  'yaw',
  'health',
  'armor',
  'dead',
  'flags',
  'msec',
  'acc',
  'shots',
  'clip',
  'punchx',
  'punchy',
  'wid',
  'nextprimary',
  'nextsecondary',
  'btn',
  'canshoot',
  'nextattack',
  'ammo',
  'seed',
  'wstate',
  'fov',
  'maxspeed',
]
const N = 40
function base(): Csv {
  const rows: number[][] = []
  for (let k = 0; k < N; k++) {
    const r = new Array(HEADER.length).fill(0)
    const set = (n: string, v: number) => {
      r[HEADER.indexOf(n)] = v
    }
    set('row', k)
    set('ent', 1)
    set('time', 200 + 0.04 * (k + 1))
    set('ox', 10 + k)
    set('oy', 5)
    set('oz', -28)
    set('vx', 250)
    set('pitch', 0.1 * k)
    set('yaw', 90)
    set('health', 100)
    set('flags', 8704)
    set('msec', 40)
    set('acc', 0.9)
    set('clip', 20)
    set('wid', 17)
    set('nextprimary', -0.34 - 0.04 * k)
    set('nextattack', 0.41 - 0.04 * k)
    set('fov', 90)
    set('maxspeed', 250)
    rows.push(r)
  }
  return { header: HEADER, rows }
}
const clone = (c: Csv): Csv => ({ header: c.header, rows: c.rows.map((r) => [...r]) })
const plant = (c: Csv, k: number, col: string, d: number) => {
  ;(c.rows[k] as number[])[c.header.indexOf(col)] += d
}

describe('divergence compare tool', () => {
  it('identical files: no divergence, text says so', () => {
    const r = compare(base(), base(), { scenario: 's' })
    expect(r.status).toBe('NO_DIVERGENCE')
    expect(r.first).toBeNull()
    expect(textLine(r)).toContain('no divergence over 40 rows')
  })

  const planted: [string, number, number, string][] = [
    ['ox', 1.0, 7, 'position'],
    ['vz', 2.0, 9, 'velocity'],
    ['yaw', 0.5, 11, 'view'],
    ['punchy', 0.05, 13, 'view'],
    ['health', -18, 15, 'health'],
    ['flags', 512, 17, 'flags'],
    ['clip', -1, 19, 'weapon'],
    ['acc', 0.0344, 21, 'weapon'],
    ['nextattack', 0.04, 3, 'weapon'],
  ]
  for (const [col, d, row, cls] of planted)
    it(`planted ${col} delta is found at row ${row} in class ${cls}`, () => {
      const sim = base()
      plant(sim, row, col, d)
      const r = compare(base(), sim, { scenario: 's' })
      expect(r.first?.row).toBe(row)
      expect(r.first?.quantity).toBe(col)
      expect(r.byClass[cls as keyof typeof r.byClass]?.row).toBe(row)
    })

  it('two classes planted at different rows: first is the earlier, each class keeps its own first row (cascade is not several defects)', () => {
    const sim = base()
    plant(sim, 8, 'oz', 3)
    plant(sim, 12, 'health', -9)
    const r = compare(base(), sim, { scenario: 's' })
    expect(r.first?.row).toBe(8)
    expect(r.byClass.position?.row).toBe(8)
    expect(r.byClass.health?.row).toBe(12)
    expect(r.byClass.velocity).toBeUndefined()
    // the quantities inside their bar at the first row are listed
    expect(r.first?.withinBar).toContain('health')
    expect(r.first?.withinBar).not.toContain('oz')
  })

  it('bar edge: exactly the bar passes, a hair over fails (position 0.5, view 0.01)', () => {
    const edge = base()
    plant(edge, 5, 'ox', 0.5)
    plant(edge, 6, 'vx', 0.5)
    plant(edge, 7, 'yaw', 0.01)
    expect(compare(base(), edge, { scenario: 's' }).status).toBe('NO_DIVERGENCE')
    const over = base()
    plant(over, 5, 'ox', 0.5001)
    expect(compare(base(), over, { scenario: 's' }).first?.row).toBe(5)
    const overV = base()
    plant(overV, 7, 'yaw', 0.0101)
    expect(compare(base(), overV, { scenario: 's' }).first?.quantity).toBe('yaw')
  })

  it('exact quantities have no slack: clip off by one fails; flags compare under the mask (FL_FAKECLIENT ignored)', () => {
    const a = base()
    plant(a, 3, 'flags', -8192)
    expect(compare(base(), a, { scenario: 's' }).status).toBe('NO_DIVERGENCE')
    const b = base()
    plant(b, 3, 'clip', 1)
    expect(compare(base(), b, { scenario: 's' }).first?.quantity).toBe('clip')
  })

  it('next* countdowns are clamped at 0 on both sides: two different "ready" negatives agree, a positive one does not', () => {
    const rig = base()
    const sim = base()
    plant(sim, 20, 'nextprimary', -5)
    expect(compare(rig, sim, { scenario: 's' }).status).toBe('NO_DIVERGENCE')
    plant(sim, 2, 'nextattack', 0.11)
    expect(compare(rig, sim, { scenario: 's' }).first?.quantity).toBe('nextattack')
  })

  it('row-count mismatch is a divergence at the shorter length', () => {
    const sim = base()
    sim.rows = sim.rows.slice(0, 30)
    const r = compare(base(), sim, { scenario: 's' })
    expect(r.status).toBe('DIVERGES')
    expect(r.first?.quantity).toBe('row-count')
    expect(r.first?.row).toBe(30)
    expect(r.rows).toEqual({ rig: 40, sim: 30, compared: 30 })
  })

  it('time offset is reported at the divergent row', () => {
    const sim = base()
    plant(sim, 4, 'ox', 2)
    plant(sim, 4, 'time', 0.0003)
    const r = compare(base(), sim, { scenario: 's' })
    expect(r.first?.timeOffset).toBeCloseTo(0.0003, 9)
  })

  it('end-state diff lists every quantity outside its bar at the last row', () => {
    const sim = base()
    plant(sim, N - 1, 'ox', 4)
    plant(sim, N - 1, 'health', -1)
    const r = compare(base(), sim, { scenario: 's' })
    expect(r.endState.map((d) => d.quantity).sort()).toEqual(['health', 'ox'])
  })

  it('CONDITION_MISMATCH is its own status, not a divergence', () => {
    const r = conditionMismatch('s', ['wid rig 17 sim 16'])
    expect(r.status).toBe('CONDITION_MISMATCH')
    expect(textLine(r)).toContain('CONDITION MISMATCH')
  })

  it('cause stays null unless a person supplies it; candidate rules are labelled INFERRED', () => {
    const sim = base()
    plant(sim, 3, 'clip', -1)
    const r = compare(base(), sim, { scenario: 's', rules: { clip: ['ammo decrement per shot'] } })
    expect(r.cause).toBeNull()
    expect(r.candidateRules).toEqual([{ rule: 'ammo decrement per shot', status: 'INFERRED' }])
    expect(compare(base(), sim, { scenario: 's', cause: 'x' }).cause).toBe('x')
  })

  it('events: shot dir at 1e-4, damage and hitgroup exact, ordinal and count mismatches, class kept apart', () => {
    const e = (kind: Ev['kind'], row: number, v: number[]): Ev => ({ kind, row, ent: 1, v })
    const rig = [
      e('shot', 5, [1, 0.0048152, -0.005583]),
      e('dmg', 5, [18, 4, 2]),
      e('shot', 9, [1, 0.0064, -0.0075]),
    ]
    const same = compare(base(), base(), {
      scenario: 's',
      rigEvents: rig,
      simEvents: rig.map((x) => ({ ...x, v: [...x.v] })),
    })
    expect(same.status).toBe('NO_DIVERGENCE')
    const nearDir = rig.map((x) => ({ ...x, v: [...x.v] }))
    ;(nearDir[0] as Ev).v[1] += 0.0001
    expect(
      compare(base(), base(), { scenario: 's', rigEvents: rig, simEvents: nearDir }).status,
    ).toBe('NO_DIVERGENCE')
    ;(nearDir[0] as Ev).v[1] += 0.00001
    expect(
      compare(base(), base(), { scenario: 's', rigEvents: rig, simEvents: nearDir }).first
        ?.quantity,
    ).toBe('shot#0.diry')
    const hg = rig.map((x) => ({ ...x, v: [...x.v] }))
    ;(hg[1] as Ev).v[1] = 2
    const r = compare(base(), base(), { scenario: 's', rigEvents: rig, simEvents: hg })
    expect(r.first?.quantity).toBe('dmg#0.hitgroup')
    expect(r.byClass.events?.row).toBe(5)
    const missing = compare(base(), base(), {
      scenario: 's',
      rigEvents: rig,
      simEvents: rig.slice(0, 2),
    })
    expect(missing.first?.row).toBe(9)
    const late = rig.map((x) => ({ ...x, v: [...x.v] }))
    ;(late[2] as Ev).row = 10
    expect(
      compare(base(), base(), { scenario: 's', rigEvents: rig, simEvents: late }).first?.quantity,
    ).toBe('shot#1.row')
  })

  it('MUTANT: ignoring a column hides a planted delta in it (the test above would go red)', () => {
    const sim = base()
    plant(sim, 7, 'ox', 1)
    expect(compare(base(), sim, { scenario: 's' }).first?.row).toBe(7)
    expect(compare(base(), sim, { scenario: 's', ignore: ['ox'] }).status).toBe('NO_DIVERGENCE')
  })

  it('MUTANT: an off-by-one row alignment turns identical data into a divergence', () => {
    expect(compare(base(), base(), { scenario: 's', simShift: 1 }).status).toBe('DIVERGES')
    expect(compare(base(), base(), { scenario: 's', simShift: -1 }).status).toBe('DIVERGES')
    expect(compare(base(), base(), { scenario: 's', simShift: 0 }).status).toBe('NO_DIVERGENCE')
  })

  it('parseCsv reads a header row and numeric rows; every compared quantity has a bar of its own class', () => {
    const c = parseCsv('a,b\n1,2\n3,4\n')
    expect(c).toEqual({
      header: ['a', 'b'],
      rows: [
        [1, 2],
        [3, 4],
      ],
    })
    expect(BARS.ox?.tol).toBe(0.5)
    expect(BARS.yaw?.tol).toBe(0.01)
    expect(BARS.clip?.tol).toBe(0)
  })
})
