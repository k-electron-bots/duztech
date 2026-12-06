import { describe, expect, it } from 'vitest'
import { sceneStats } from '../src/scene-stats'

type Node = { children: Node[]; isMesh?: boolean; isLight?: boolean; visible?: boolean }
const n = (o: Partial<Node> = {}, children: Node[] = []): Node => ({ children, ...o })

describe('sceneStats', () => {
  it('counts every object, meshes, lights and visible meshes through nested groups', () => {
    const root = n({}, [
      n({ isMesh: true }),
      n({}, [n({ isMesh: true, visible: false }), n({ isLight: true })]),
    ])
    expect(sceneStats(root)).toEqual({ objects: 5, meshes: 2, lights: 1, visibleMeshes: 1 })
  })
  it('an empty scene is just the root', () => {
    expect(sceneStats(n())).toEqual({ objects: 1, meshes: 0, lights: 0, visibleMeshes: 0 })
  })
})
