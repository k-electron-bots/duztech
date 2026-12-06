import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'
import { liveBoxes } from '../src/damage'
import { TRACE_HITBOX_EPSILON, traceLive } from '../src/pose'
export const GN: Record<number,string> = {1:'head',2:'chest',3:'stomach',4:'arm',5:'arm',6:'leg',7:'leg'}
/** bands of groups along z at lateral, ray from the shooter eye toward the victim's (x, y+lateral, z) */
export function bands(victimYaw: number, dist: number, lateral: number, pre = 80, shooterSetup?: (g: Game)=>void) {
  const g = new Game(loadArena(), 5); g.awaitingStart = false
  const a = g.addPlayer(1,'a','T'); const b = g.addPlayer(2,'b','CT')
  for (let i=0;i<pre;i++) g.step()
  a.move.pos=[-1500,-500,-64]; b.move.pos=[-1500+dist,-500,-64]
  a.input={...a.input,cmd:{...a.input.cmd,yaw:victimYaw}}
  g.step()
  const e = g.eyePos(b)
  const body = (g as any).bodies(g.tick) as import("../src/damage").Body[]
  const v = body.find(x=>x.id===1)!
  const bx = liveBoxes(v)!
  const out: string[] = []; let last=''; let start=0
  for (let z=-2; z<=75; z+=0.25) {
    const tgt=[a.move.pos[0], a.move.pos[1]+lateral, a.move.pos[2]+z]
    const d=[tgt[0]-e[0], tgt[1]-e[1], tgt[2]-e[2]]
    const r = traceLive(bx,[e[0]-a.move.pos[0], e[1]-a.move.pos[1], e[2]-a.move.pos[2]], d, TRACE_HITBOX_EPSILON, 1)
    const n = r ? GN[r.group] : 'miss'
    if (n!==last) { if (last) out.push(`${last} z[${start}..${(z-0.25)}]`); last=n; start=z }
  }
  out.push(`${last} z[${start}..75]`)
  return { eyeZ: e[2]-a.move.pos[2], gait: JSON.stringify(a.gait), out }
}
/** best aim (lateral,z) per group: the grid point whose nearest non-group cell is farthest (L-inf, in cells). */
export function best(victimYaw: number, dist: number, pre = 80) {
  const g = new Game(loadArena(), 5); g.awaitingStart = false
  const a = g.addPlayer(1,'a','T'); const b = g.addPlayer(2,'b','CT')
  for (let i=0;i<pre;i++) g.step()
  a.move.pos=[-1500,-500,-64]; b.move.pos=[-1500+dist,-500,-64]
  a.input={...a.input,cmd:{...a.input.cmd,yaw:victimYaw}}
  g.step()
  const e = g.eyePos(b)
  const v = ((g as any).bodies(g.tick) as import("../src/damage").Body[]).find(x=>x.id===1)!
  const bx = liveBoxes(v)!
  const Z0=-2, ZS=0.5, NZ=156, L0=-16, LS=0.5, NL=65
  const grid: string[][] = []
  for (let li=0; li<NL; li++) { grid.push([])
    for (let zi=0; zi<NZ; zi++) {
      const lat=L0+li*LS, z=Z0+zi*ZS
      const tgt=[a.move.pos[0], a.move.pos[1]+lat, a.move.pos[2]+z]
      const d=[tgt[0]-e[0], tgt[1]-e[1], tgt[2]-e[2]]
      const r = traceLive(bx,[e[0]-a.move.pos[0], e[1]-a.move.pos[1], e[2]-a.move.pos[2]], d, TRACE_HITBOX_EPSILON, 1)
      grid[li]!.push(r ? GN[r.group]! : 'miss')
    } }
  const res: Record<string,string> = {}
  for (const name of ['head','chest','stomach','leg','arm']) {
    let bm=-1,bl=0,bz=0
    for (let li=0; li<NL; li++) for (let zi=0; zi<NZ; zi++) {
      if (grid[li]![zi]!==name) continue
      let m=0
      for (; m<12; m++) { let ok=true
        for (let dl=-m-1; dl<=m+1&&ok; dl++) for (let dz=-m-1; dz<=m+1; dz++) {
          const l2=li+dl,z2=zi+dz
          if (l2<0||l2>=NL||z2<0||z2>=NZ||grid[l2]![z2]!==name) { ok=false; break } }
        if (!ok) break }
      if (m>bm) { bm=m; bl=L0+li*LS; bz=Z0+zi*ZS }
    }
    res[name]= bm<0 ? 'none' : `lat ${bl} z ${bz} margin ${(bm+1)*0.5}u`
  }
  return { gait: JSON.stringify(a.gait), res }
}
