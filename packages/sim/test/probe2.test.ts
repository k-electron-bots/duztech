import { it } from 'vitest'
import { traceShot } from '../src/damage'
import { World } from '../src/world'
it('p', () => {
  const world = new World([[5000, -100, 0, 5020, 100, 200]])
  const body = { id: 2, pos: [300, 0, 0] as [number, number, number], ducked: false, yaw: 90, health: 100, armor: 0, helmet: false, alive: true }
  let last=''
  for (let z=0; z<=75; z+=0.25) { const r=traceShot(world,[0,0,z],[1,0,0],[body],1); const n = r.kind==='player'? `${r.group}@${(r.dist-300).toFixed(5)}`:'miss'; const g=n.split('@')[0]!; if(g!==last){console.log('RUN z'+z+' '+n); last=g} }
  for (const z of [53]) { const r=traceShot(world,[0,0,z],[1,0,0],[body],1); console.log('RUN at z'+z+' '+(r.kind==='player'? `${r.group} d=${r.dist.toFixed(9)}`:'miss')) }
})
