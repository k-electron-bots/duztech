import { readFileSync } from 'node:fs'
import { it } from 'vitest'
import { deployGun, newGun, tickGun, tryFire } from '../src/gun'
import { Rng } from '../src/rng'
it('gun', () => {
  const rd = (f: string) => readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split(',').map(Number))
  const inp = rd('/home/sandbox/rig/in-acc.csv'); const out = rd('/home/sandbox/rig/out-acc.csv').slice(1)
  const g = newGun('ak47'); deployGun(g, 0)
  const rng = new Rng(1)
  const lines: string[] = []
  let prevFire = false
  for (let i = 0; i < out.length; i++) {
    const fire = (inp[i][3] & 1) !== 0
    tickGun(g, i)
    tryFire(g, { tick: i, seed: 0, speed2d: 0, onGround: true, ducked: false, yaw: 0, pitch: 0, trigger: fire, triggerEdge: fire && !prevFire, rng })
    prevFire = fire
    const o = out[i]
    const key = `${g.ammo}|${Math.ceil(g.shots - 1e-9)}|${g.acc.toFixed(3)}`
    const okey = `${o[16]}|${o[15]}|${o[14].toFixed(3)}`
    if (i === 0 || key !== lines.__p || okey !== lines.__o) {}
    lines.push(`${i} sim clip=${g.ammo} shots=${g.shots.toFixed(2)} acc=${g.acc.toFixed(3)} punch=${g.punchPitch.toFixed(3)},${g.punchYaw.toFixed(3)} | ref clip=${o[16]} shots=${o[15]} acc=${o[14].toFixed(3)} punch=${(-o[17]).toFixed(3)},${o[18].toFixed(3)}`)
  }
  console.log(lines.filter((_, i) => [74,75,76,77,86,96,126,136,139,140,150,170,176,178,180,181,183,190,196,197,198,199,200,260].includes(i)).join('\n'))
})
