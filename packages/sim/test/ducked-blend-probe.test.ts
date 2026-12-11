import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Body, traceShot } from '../src/damage'

// Rig probe rows against a DUCKED victim (fixtures/oracle/duel/ducked-blend-probe, README there). The ducked body's
// hitboxes move with the gait blend: the aim yaw blend (m_flYaw) swings 53 -> 134 between the captured shot and the
// probe replay. Corrected src sign 2026-12-09 (judge order): the shifted (b)/(c)/nudge rays meet the victim at its
// row-95 origin (src' = src + (row-95 origin - printed origin)); the wrong-sign rows are withdrawn. The corrected
// blend sweep is a single contiguous miss band: HIT at 53/80/100, MISS at 107/120/127/134, HIT at 140/148/160 - the
// ducked cell misses only inside about 107..134, and the live blend 134 sits inside it. m134 is the moving-ducked
// probe (gaitseq 5 crouchrun), measured-agreeing. Hit/miss is exact; hitgroup is exact on the engine row of record
// with the sim side asserted at group level (LIVE_GROUP maps hg 4 and 5 to arms); frac is compared in 8192u units
// after the unnormalized-dir rule: engine frac * 8192 vs sim t within 0.01u.
const DIR = 'test/fixtures/oracle/duel/ducked-blend-probe'
const num = (s: string) => Number.parseFloat(s)

const yawBlend = (angY: number, gaitYaw: number): number => {
  let fy = (angY - gaitYaw) % 360
  if (fy < -180) fy += 360
  else if (fy > 180) fy -= 360
  fy = (fy / 90) * 128 + 127
  fy = Math.max(0, Math.min(255, fy))
  return 255 - fy
}

interface Probe {
  src: number[]
  dir: number[]
  frac: number
  hg: number
  ent: number
}
const parse = (file: string) => {
  const text = readFileSync(`${DIR}/${file}`, 'utf8')
  const hdr = text.split('\n').find((l) => l.startsWith('DUZHBHDR')) as string
  const kv = (k: string) => (hdr.match(new RegExp(`${k}=([^ ]+)`)) as RegExpMatchArray)[1] as string
  const org = kv('org').split(',').map(num)
  const ang = kv('ang').split(',').map(num)
  const rays = text
    .split('\n')
    .filter((l) => l.startsWith('# ray: '))
    .map((l) => l.slice(7).split(',').map(num))
  const probes: Probe[] = text
    .split('\n')
    .filter((l) => l.startsWith('DUZPRB row'))
    .map((l) => {
      const g = (k: string) =>
        (l.match(new RegExp(`${k}=([^ ]+)`)) as RegExpMatchArray)[1] as string
      return {
        src: g('src').split(',').map(num),
        dir: g('dir').split(',').map(num),
        frac: num(g('frac')),
        hg: Number.parseInt(g('hg')),
        ent: Number.parseInt(g('ent')),
      }
    })
  return {
    org,
    ang,
    gaityaw: num(kv('gaityaw')),
    gaitseq: Number.parseInt(kv('gaitseq')),
    rays,
    probes,
  }
}

const run = (file: string) => {
  const p = parse(file)
  const pos: [number, number, number] = [
    p.org[0] as number,
    p.org[1] as number,
    (p.org[2] as number) - 18,
  ]
  const body: Body = {
    id: 2,
    pos,
    ducked: true,
    yaw: p.ang[1] as number,
    pose: 'onehanded',
    gait: {
      b0: yawBlend(p.ang[1] as number, p.gaityaw),
      b1: 127,
      yaw: p.gaityaw,
      anglesX: p.ang[0] as number,
      seq: p.gaitseq,
    },
    health: 100,
    armor: 0,
    helmet: false,
    alive: true,
  }
  // The real shot path (traceShot -> the ducked victim's boxes), an empty world, the engine's unnormalized ray normalized.
  const world = { raycast: () => Number.POSITIVE_INFINITY }
  return p.rays.map((r, i) => {
    const pr = p.probes[i] as Probe
    const len = Math.hypot(r[3] as number, r[4] as number, r[5] as number)
    const hit = traceShot(
      world,
      [r[0] as number, r[1] as number, r[2] as number],
      [(r[3] as number) / len, (r[4] as number) / len, (r[5] as number) / len],
      [body],
      1,
    )
    // sim_t / |d| is the engine's frac * 8192 (the rig prints the unnormalized-dir frac)
    return { pr, hit: hit.kind === 'player' ? { group: hit.group, t: hit.dist / len } : null }
  })
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.keylines.txt'))
const GROUP = ['', 'head', 'chest', 'stomach', 'arms', 'arms', 'legs', 'legs']
// HIT rows: engine hitgroup of record (the sim side is asserted at group level: hg 4 and 5 both resolve to arms).
const HITS: Record<string, number> = {
  's5l1-a-r1': 1,
  's4l4-a-r1': 2,
  's5l1-m134-r1': 5,
}
// MISS rows: the engine's world frac of record per DUZPRB line, in file order.
const MISS_FRAC: Record<string, number[]> = {
  's4l4-b-r1': [0.094404],
  's4l4-b-n-r1': [0.0956725, 0.0931956],
  's4l4-c-r1': [0.094404],
  's5l1-b-r1': [0.1962619],
  's5l1-b-n-r1': [0.1962623, 0.1962616],
  's5l1-c-r1': [0.1962619],
  's5l1-c-n-r1': [0.1962623, 0.1962616],
}

describe('ducked victim, rig probe rows', () => {
  it('has all ten probe files', () => expect(files.length).toBe(10))
  for (const f of files) {
    const key = f.replace('.keylines.txt', '')
    it(key, () => {
      for (const [i, { pr, hit }] of run(f).entries()) {
        if (key in HITS) {
          expect(pr.ent).toBe(2)
          expect(hit, 'sim must HIT').not.toBeNull()
          expect(hit?.group).toBe(GROUP[HITS[key] as number])
          expect(pr.hg).toBe(HITS[key])
          expect(Math.abs(pr.frac * 8192 - (hit?.t ?? 1e9))).toBeLessThan(0.01)
        } else {
          // the engine's entity trace misses (ent 0): the sim must miss too, and the engine's
          // world frac is pinned per row of record
          const fracs = MISS_FRAC[key] as number[]
          expect(fracs, `no MISS frac pin for ${key}`).toBeDefined()
          expect(pr.ent).toBe(0)
          expect(hit, 'sim must MISS').toBeNull()
          expect(Math.abs((pr.frac - (fracs[i] as number)) * 8192)).toBeLessThan(0.01)
        }
      }
    })
  }
})
