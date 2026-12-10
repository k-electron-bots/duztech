import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Body, liveBoxes } from '../src/damage'
import { traceLiveHull } from '../src/pose'

// Rig probe rows against a DUCKED victim (fixtures/oracle/duel/ducked-blend-probe, README there). The ducked body's
// hitboxes move with the gait blend: the aim yaw blend (m_flYaw) swings 53 -> 134 between the captured shot and the
// probe replay. Hit/miss and hitgroup are exact; frac is compared in 8192u units after the unnormalized-dir rule:
// engine frac * 8192 vs sim t (traceLiveHull on the unnormalized ray) within 0.01u.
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
  return { org, ang, gaityaw: num(kv('gaityaw')), rays, probes }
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
      seq: 2,
    },
    health: 100,
    armor: 0,
    helmet: false,
    alive: true,
  }
  const live = liveBoxes(body)
  if (!live) throw new Error('ducked victim is not on the live crouch path')
  return p.rays.map((r, i) => {
    const pr = p.probes[i] as Probe
    // the ray file is the input; the probe line's printed src is a rounding of it
    const hit = traceLiveHull(
      live,
      [r[0] - pos[0], r[1] - pos[1], r[2] - pos[2]].map((v, k) => v) as number[],
      [r[3] as number, r[4] as number, r[5] as number],
    )
    return { pr, hit }
  })
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.keylines.txt'))
const HITS: Record<string, number> = {
  's5l1-a-r1': 1,
  's4l4-a-r1': 2,
  's4l4-b-r1': 2,
  's4l4-c-r1': 2,
}

describe('ducked victim, rig probe rows', () => {
  it('has all eight probe files', () => expect(files.length).toBe(8))
  for (const f of files) {
    const key = f.replace('.keylines.txt', '')
    it(key, () => {
      for (const { pr, hit } of run(f)) {
        if (key in HITS) {
          expect(pr.ent).toBe(2)
          expect(hit, 'sim must HIT').not.toBeNull()
          expect(hit?.group).toBe(HITS[key])
          expect(pr.hg).toBe(HITS[key])
          expect(Math.abs(pr.frac * 8192 - (hit?.t ?? 1e9))).toBeLessThan(0.01)
        } else {
          // the engine's entity trace misses (ent 0, world frac 0.19143): the sim must miss too
          expect(pr.ent).toBe(0)
          expect(hit, 'sim must MISS').toBeNull()
        }
      }
    })
  }
})
