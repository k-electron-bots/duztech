// #81 PR B (docs/lighting-spec.md section C, Karim ruling 12-03): our own procedural
// texture factors for stair / ledge / floor / wall readability. ADR 0004: no bundled
// textures - everything is computed from world position, in GLSL at render time with
// TS twins below for the pinned numbers. Step faces facing north/south get no direct
// sun, so the stair cue is a gradient band per 16u riser from the texture, not the light.
import type * as THREE from 'three'

/** Riser height everywhere in the arena (spec section C). */
export const STEP_UNITS = 16

const BAND_DARK = 0.82 // [B] bottom of each riser band; the lip reads 1.0+
const BAND_RANGE = 0.2

/** Brightness ramp across one 16u riser cell: dark at the base, bright at the lip, crisp reset. */
export function stepBandFactor(z: number): number {
  const f = (((z % STEP_UNITS) + STEP_UNITS) % STEP_UNITS) / STEP_UNITS
  return BAND_DARK + BAND_RANGE * f
}

/** Measured stair volumes (spec section C): north flight z48..208, south flight z-48..32. */
export function inStairRegion(x: number, y: number, z: number): boolean {
  if (x < -2560 || x > -1024) return false
  const north = y >= -128 && y <= 48 && z >= 48 && z <= 208
  const south = y >= -960 && y <= -128 && z >= -48 && z <= 32
  return north || south
}

/** Subtle 64u checker for ground readability, +/-4%. */
export function floorGridFactor(x: number, y: number): number {
  const cx = Math.floor(x / 64) & 1
  const cy = Math.floor(y / 64) & 1
  return cx ^ cy ? 1.04 : 0.96
}

export const proceduralVertexChunk = ['varying vec3 vDuzWorld;', 'varying vec3 vDuzNormal;'].join(
  '\n',
)

// GLSL twins of the TS factors above (pinned numbers: 16u band, measured stair boxes, 64u grid).
export const proceduralFragmentChunk = `
varying vec3 vDuzWorld;
varying vec3 vDuzNormal;
float duzStepBand(float z) { return 0.82 + 0.20 * fract(z / 16.0); }
bool duzInStair(vec3 p) {
  bool inX = p.x >= -2560.0 && p.x <= -1024.0;
  bool north = p.y >= -128.0 && p.y <= 48.0 && p.z >= 48.0 && p.z <= 208.0;
  bool south = p.y >= -960.0 && p.y <= -128.0 && p.z >= -48.0 && p.z <= 32.0;
  return inX && (north || south);
}
float duzFloorGrid(vec2 p) {
  float cx = mod(floor(p.x / 64.0), 2.0);
  float cy = mod(floor(p.y / 64.0), 2.0);
  return mod(cx + cy, 2.0) < 1.0 ? 0.96 : 1.04;
}
`

const proceduralApplyChunk = `
{
  float duzF = 1.0;
  if (vDuzNormal.z > 0.7) duzF = duzFloorGrid(vDuzWorld.xy);
  if (duzInStair(vDuzWorld)) duzF *= duzStepBand(vDuzWorld.z);
  diffuseColor.rgb *= duzF;
}
`

/** Inject the world-space procedural factors into a Lambert material (non-water world meshes). */
export function applyProcedural(mat: THREE.MeshLambertMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${proceduralVertexChunk}`)
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvDuzWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      )
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvDuzNormal = normalize(mat3(modelMatrix) * objectNormal);',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${proceduralFragmentChunk}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${proceduralApplyChunk}`)
  }
}
