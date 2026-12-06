import { Game } from '../src/game'
export type Sc = (dz: number, lat: number) => string
export function printScan(name: string, sc: Sc, zs: number[], ls: number[]) {
  console.log('RUN '+name+' lat '+ls.join(' '))
  for (const z of zs) console.log('RUN z'+z+' '+ls.map(l=>sc(z,l)).join(' '))
}
export const aim = (g: Game, from: number, to: number, dz: number, lat: number, latAxis: 'x'|'y' = 'y') => {
  const s=g.players.get(from)!, t=g.players.get(to)!
  const e=g.eyePos(s)
  const dx=t.move.pos[0]+(latAxis==='x'?lat:0)-e[0], dy=t.move.pos[1]+(latAxis==='y'?lat:0)-e[1], dzz=t.move.pos[2]+dz-e[2]
  return {yaw:Math.atan2(dy,dx)*180/Math.PI,pitch:-Math.atan2(dzz,Math.hypot(dx,dy))*180/Math.PI}
}
