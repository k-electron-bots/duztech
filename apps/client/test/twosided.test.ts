import renderData from '@duztech/sim/src/maps/arena-render.json'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bakePoly, duplicateFaces, flipWinding, outwardNormal } from '../src/bakedworld'
import { buildMap } from '../src/world3d'

// Row 1.234: the compiled arena holds 184 pairs of exact duplicate faces, one per side of the plane (169 on the
// world-bottom slab at z=-384, 15 on the pool sheet at z=-64). The reference engine draws the face whose front the
// viewer is on. The client drew both double-sided, which z-fought two different bakes and blended water twice.

const polys = (renderData as { polys: { t: string; v: number[][] }[] }).polys
const dup = duplicateFaces(polys)

const ccw = (t: number[]): THREE.Vector3 => {
  const a = new THREE.Vector3(t[0], t[1], t[2])
  const b = new THREE.Vector3(t[3], t[4], t[5])
  const c = new THREE.Vector3(t[6], t[7], t[8])
  return b.sub(a).cross(c.sub(a)).normalize()
}

describe('two-sided duplicate faces (row 1.234)', () => {
  it('finds the 184 pairs (368 polys): 169 slab pairs and 15 water pairs', () => {
    expect(dup.size).toBe(368)
    const water = [...dup].filter((i) => (polys[i] as { t: string }).t.startsWith('!'))
    expect(water.length).toBe(30)
  })

  it('each duplicate draws with its front (opposite the BSP counter-clockwise normal) up in its lit side', () => {
    for (const i of dup) {
      const v = (polys[i] as { v: number[][] }).v
      const out = outwardNormal(v)
      const tris = flipWinding(bakePoly(v)).positions
      for (let t = 0; t + 8 < tris.length; t += 9) {
        const n = ccw(tris.slice(t, t + 9))
        if (n.lengthSq() < 0.5) continue // degenerate fan triangle
        expect(n.x * out[0] + n.y * out[1] + n.z * out[2]).toBeGreaterThan(0.999)
      }
    }
  })

  it('a ray from either side of a duplicate pair hits exactly one face of it (the viewer-side one)', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    const meshes = scene.children.filter((c) => c instanceof THREE.Mesh)
    const ray = new THREE.Raycaster()
    for (const [tex, z] of [
      ['', -384],
      ['!watergreen', -64],
    ] as const) {
      const i = [...dup].find((k) => {
        const p = polys[k] as { t: string; v: number[][] }
        return p.t === tex && p.v.every((q) => q[2] === z)
      }) as number
      const v = (polys[i] as { v: number[][] }).v
      const cx = v.reduce((s, q) => s + (q[0] as number), 0) / v.length
      const cy = v.reduce((s, q) => s + (q[1] as number), 0) / v.length
      for (const dir of [-1, 1]) {
        ray.set(new THREE.Vector3(cx + 0.37, cy + 0.11, z - dir * 40), new THREE.Vector3(0, 0, dir))
        const hits = ray
          .intersectObjects(meshes, false)
          .filter((h) => Math.abs(h.point.z - z) < 0.01)
        expect(hits.length).toBe(1)
        // ...and it is the face that faces the viewer, so it carries that side's bake
        const key = (q: number[][]) =>
          q
            .map((x) => x.join(','))
            .sort()
            .join(';')
        const want = [...dup]
          .map((k) => (polys[k] as { v: number[][] }).v)
          .find(
            (w) => key(w) === key(v) && -dir * (outwardNormal(w)[2] as number) > 0,
          ) as number[][]
        const hit = hits[0] as THREE.Intersection
        const col = (hit.object as THREE.Mesh).geometry.getAttribute('color')
        expect(col.getX((hit.face as THREE.Face).a)).toBeCloseTo(
          bakePoly(want).colors[0] as number,
          6,
        )
      }
    }
  })
})
