import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { buildMap } from '../src/world3d'

// Rows 1.64 and 1.358a [R]: the arena has no fog entity. Keep the sky color.
describe('arena world visibility', () => {
  it('builds the world with a sky color and no scene fog', () => {
    const scene = new THREE.Scene()
    buildMap(null as never, scene)
    expect(scene.background).toBeInstanceOf(THREE.Color)
    expect((scene.background as THREE.Color).getHex()).toBe(0x9fc4e8)
    expect(scene.fog).toBeNull()
  })
})
