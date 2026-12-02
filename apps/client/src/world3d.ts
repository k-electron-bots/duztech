import type { GameMap } from '@duztech/sim'
import * as THREE from 'three'

// Flat colors per the source texture set texture (deviation D1 in ADR 0004: no WAD textures).
const COLORS: Record<string, number> = {
  AzDirt: 0x8b6b45,
  AzGrass: 0x5f7f3a,
  AzGrnd: 0xc9a56b,
  AzStatA: 0xb9a37c,
  AzTrim: 0x8a7352,
  AzWll: 0xd3b988,
  game_fj2dk: 0x9a7a4a,
  out_rk5: 0x7a756c,
  out_snbag2: 0xa89463,
  watergreen: 0x2f7f6f,
}

export function buildMap(map: GameMap, scene: THREE.Scene): void {
  for (const b of map.boxes) {
    const [x0, y0, z0, x1, y1, z1] = b.box
    const geo = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
    const side = new THREE.Color(COLORS[map.materials[b.side] as string] ?? 0x999999)
    const top = new THREE.Color(COLORS[map.materials[b.top] as string] ?? 0x999999)
    const mats = [side, side, side, side, top, side].map(
      (c, i) =>
        new THREE.MeshLambertMaterial({
          color: c.clone().multiplyScalar(i < 4 ? (i < 2 ? 0.85 : 0.75) : i === 4 ? 1 : 0.6),
        }),
    )
    const m = new THREE.Mesh(geo, mats)
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    scene.add(m)
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }),
    )
    edges.position.copy(m.position)
    scene.add(edges)
  }
  // Water trench: translucent plane, visual only in phase 1.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(256, 1088),
    new THREE.MeshBasicMaterial({ color: 0x2f9f8f, transparent: true, opacity: 0.55 }),
  )
  water.position.set(-1792, -480, -64)
  scene.add(water)
  const [r, g, bl] = map.sunColor
  const sun = new THREE.DirectionalLight(
    new THREE.Color(r, g, bl).lerp(new THREE.Color(1, 1, 1), 0.5),
    1.4,
  )
  sun.position.set(-600, -400, 1000)
  scene.add(sun, new THREE.AmbientLight(0xffffff, 1.1))
  scene.background = new THREE.Color(0x9fc4e8)
  scene.fog = new THREE.Fog(0x9fc4e8, 2500, 6000)
}
