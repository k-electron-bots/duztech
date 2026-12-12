import * as THREE from 'three'

// Reused by all remote avatars. Four tiles: original pixel face, profile edge, plain, unused.
// Rows in a DataTexture run bottom to top. Colors multiply the existing appearance palette.
const TILE = 16
const SIDE = TILE * 2
const pixels = new Uint8Array(SIDE * SIDE * 4)
for (let y = 0; y < SIDE; y++) {
  for (let x = 0; x < SIDE; x++) {
    const u = x % TILE
    const v = y % TILE
    let shade = 184
    if (y < TILE && x < TILE) {
      const eye = v >= 8 && v <= 11 && ((u >= 2 && u <= 5) || (u >= 10 && u <= 13))
      const mouth = v >= 3 && v <= 4 && u >= 5 && u <= 10
      const brow = v >= 13 && u > 0 && u < 15
      shade = eye || mouth ? 36 : brow ? 232 : 255
    } else if (y < TILE) {
      shade = u >= 10 ? 255 : 160
    }
    pixels.set([shade, shade, shade, 255], (y * SIDE + x) * 4)
  }
}

const map = new THREE.DataTexture(pixels, SIDE, SIDE)
map.colorSpace = THREE.SRGBColorSpace
map.magFilter = THREE.NearestFilter
map.minFilter = THREE.NearestMipmapLinearFilter
map.generateMipmaps = true
map.needsUpdate = true

const SIZE = 20
const HEIGHT = 16
const geometry = new THREE.BoxGeometry(SIZE, SIZE, HEIGHT)
const { normal, position, uv } = geometry.attributes
for (let i = 0; i < position.count; i++) {
  const front = normal.getX(i) > 0
  const profile = normal.getY(i) !== 0
  // +X is forward; on either profile the wrap belongs at its +X edge.
  const u = front ? -position.getY(i) / SIZE + 0.5 : position.getX(i) / SIZE + 0.5
  const v = position.getZ(i) / HEIGHT + 0.5
  const atlas = (tile: number, f: number) => (tile * TILE + 0.5 + f * (TILE - 1)) / SIDE
  uv.setXY(i, atlas(profile ? 1 : 0, u), atlas(front || profile ? 0 : 1, v))
}

export function makeAvatarHead(
  color: number,
): THREE.Mesh<THREE.BoxGeometry, THREE.MeshLambertMaterial> {
  const head = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, map }))
  head.position.z = 70 // keep the previous neck line and visual height
  return head
}
