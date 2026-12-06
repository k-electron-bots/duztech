// Test seam for playtests: object counts of a scene graph, read on demand through `window.__duz.resources()`.
// Nothing runs per frame; the walk happens only when a harness asks, so production play pays nothing.

interface Node3 {
  children: Node3[]
  isMesh?: boolean
  isLight?: boolean
  visible?: boolean
}

export interface SceneStats {
  objects: number
  meshes: number
  lights: number
  visibleMeshes: number
}

/** Count every object under (and including) `root`; a hidden mesh counts as a mesh but not a visible one. */
export function sceneStats(root: Node3): SceneStats {
  const s: SceneStats = { objects: 0, meshes: 0, lights: 0, visibleMeshes: 0 }
  const stack: Node3[] = [root]
  for (let o = stack.pop(); o; o = stack.pop()) {
    s.objects++
    if (o.isMesh) {
      s.meshes++
      if (o.visible !== false) s.visibleMeshes++
    }
    if (o.isLight) s.lights++
    for (const c of o.children) stack.push(c)
  }
  return s
}
