import renderData from '@duztech/sim/src/maps/arena-render.json'
import type { GameMap } from '@duztech/sim'
import * as THREE from 'three'
import { addLights, shadowQuality } from './lighting'
import { bakePoly } from './bakedworld'
import { chunkTriangles } from './world-chunks'
import { applyProcedural, isRiserFace } from './texfx'

// Flat color per source texture (ADR 0004: textures are not redistributed; geometry is exact).
const COLORS: Record<string, number> = {
  AzDirt: 0x8b6b45,
  AzGrass: 0x7d9c52, // #85 re-review: lightened so sun-lit floors read mid-green, not near black
  AzGrnd: 0xc9a56b,
  AzStatA: 0xb9a37c,
  AzTrim: 0x8a7352,
  AzWll: 0xd3b988,
  game_fj2dk: 0x9a7a4a,
  out_rk5: 0x7a756c,
  out_snbag2: 0xa89463,
  watergreen: 0x2f7f6f,
}
/** [U] World chunk edge in map units (the arena is ~2600 x 2500). */
const WORLD_CHUNK_CELL = 400
const baseName = (n: string) => n.replace(/^[-!+]\d?/, '').replace(/^\d/, '')

/** Renders every face of the compiled map, exactly as measured (no merging, no simplification). */
export function buildMap(_map: GameMap, scene: THREE.Scene): void {
  const byTex = new Map<string, number[]>()
  const colByTex = new Map<string, number[]>()
  for (const poly of (renderData as { polys: { t: string; v: number[][] }[] }).polys) {
    const v = poly.v
    if (v.length < 3) continue
    let arr = byTex.get(poly.t)
    let col = colByTex.get(poly.t)
    if (!arr || !col) {
      arr = []
      col = []
      byTex.set(poly.t, arr)
      colByTex.set(poly.t, col)
    }
    // #336 (row 1.65): own sun bake as per-vertex grey on the 16u luxel grid; water stays unbaked-white.
    const baked = bakePoly(v)
    for (const x of baked.positions) arr.push(x)
    for (const x of baked.colors) col.push(x)
  }
  for (const [tex, pos] of byTex) {
    const name = baseName(tex)
    const water = tex.startsWith('!')
    const col = colByTex.get(tex) as number[]
    // The world is split into XY cells so three.js can frustum-cull it (world-chunks.ts). Water stays one
    // mesh: transparent meshes sort back to front per mesh, and splitting would change how the sheet blends.
    const chunks = water ? [{ pos, col }] : chunkTriangles(pos, col, WORLD_CHUNK_CELL)
    // One material per texture, shared by its chunks (same program and uniforms as before the split).
    // Unlit: the bake carries world lighting (judge ruling, #336); real-time lights stay for avatars.
    const mat = new THREE.MeshBasicMaterial({
      color: COLORS[name] ?? 0x999999,
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: water,
      opacity: water ? 0.55 : 1,
    })
    // #81 PR B: procedural step bands + floor grid on solid world meshes; water stays flat.
    if (!water) applyProcedural(mat)
    for (const chunk of chunks) {
      const cpos = chunk.pos
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3))
      // #81 PR B: tag real riser faces per triangle so the 16u step band lands on
      // stairs only, never on tall walls inside the flight box (screenshot moire fix).
      const step = new Float32Array(cpos.length / 3)
      for (let t = 0; t < cpos.length; t += 9) {
        if (
          isRiserFace([
            [cpos[t], cpos[t + 1], cpos[t + 2]],
            [cpos[t + 3], cpos[t + 4], cpos[t + 5]],
            [cpos[t + 6], cpos[t + 7], cpos[t + 8]],
          ])
        ) {
          step[t / 3] = step[t / 3 + 1] = step[t / 3 + 2] = 1
        }
      }
      geo.setAttribute('aStep', new THREE.BufferAttribute(step, 1))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(chunk.col, 3))
      geo.computeVertexNormals()
      const mesh = new THREE.Mesh(geo, mat)
      // #81: the world casts (statues, sandbags, ledges, walls) and receives (floors).
      // #85 r5 S1: except water - a transparent sheet still writes full depth into the
      // shadow map and darkened the pool bed, which the reference never shades.
      mesh.castShadow = !water
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  }
  // #81, docs/lighting-spec.md: one directional sun + neutral hemisphere ambient, no other lights.
  // #85 review: addLights also adds sun.target so the shadow camera aims at the arena.
  addLights(scene, shadowQuality())
  scene.background = new THREE.Color(0x9fc4e8)
  scene.fog = new THREE.Fog(0x9fc4e8, 2500, 6000)
}
