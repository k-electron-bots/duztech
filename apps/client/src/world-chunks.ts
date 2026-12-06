// Spatial split of the baked world. One mesh per texture spans the whole arena, so its bounding sphere is
// always in view and three.js can never cull it: every frame submits every triangle. Splitting each texture's
// triangles into XY cells gives each chunk a tight bounding sphere, so off-screen cells (and cells outside the
// sun's shadow camera) are skipped. The triangles, vertex colors and winding are unchanged.

export interface Chunk {
  pos: number[]
  col: number[]
}

/** Group non-indexed triangles (9 position + 9 color numbers each) by the XY cell of their centroid. */
export function chunkTriangles(pos: number[], col: number[], cell: number): Chunk[] {
  const cells = new Map<string, { cx: number; cy: number; chunk: Chunk }>()
  for (let t = 0; t + 8 < pos.length; t += 9) {
    const cx = Math.floor(
      ((pos[t] as number) + (pos[t + 3] as number) + (pos[t + 6] as number)) / 3 / cell,
    )
    const cy = Math.floor(
      ((pos[t + 1] as number) + (pos[t + 4] as number) + (pos[t + 7] as number)) / 3 / cell,
    )
    const k = `${cx},${cy}`
    let e = cells.get(k)
    if (!e) {
      e = { cx, cy, chunk: { pos: [], col: [] } }
      cells.set(k, e)
    }
    for (let i = 0; i < 9; i++) {
      e.chunk.pos.push(pos[t + i] as number)
      e.chunk.col.push(col[t + i] as number)
    }
  }
  return [...cells.values()].sort((a, b) => a.cx - b.cx || a.cy - b.cy).map((e) => e.chunk)
}
