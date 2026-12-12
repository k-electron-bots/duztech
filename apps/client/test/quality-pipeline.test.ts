import { describe, expect, it } from 'vitest'
import type * as THREE from 'three'
import { QualityPipeline, targetSize } from '../src/quality-pipeline'

function stubRenderer(calls: string[]) {
  return {
    setRenderTarget: (t: unknown) => calls.push(`target:${t ? 'scene' : 'canvas'}`),
    clear: () => calls.push('clear'),
    render: () => calls.push('blit'),
  }
}

describe('render-scale target sizing', () => {
  it('scales the shading target by viewport, pixel ratio and level scale', () => {
    expect(targetSize(1765, 993, 1, 1)).toEqual({ width: 1765, height: 993 })
    expect(targetSize(1765, 993, 2, 0.5)).toEqual({ width: 1765, height: 993 })
    expect(targetSize(1765, 993, 1, 0.7)).toEqual({ width: 1236, height: 695 })
    // Never degenerate, even at tiny sizes.
    expect(targetSize(3, 2, 1, 0.5)).toEqual({ width: 2, height: 1 })
  })
})

describe('quality pipeline render path', () => {
  it('renders world passes into the target, then blits to the canvas', () => {
    const calls: string[] = []
    const pipe = new QualityPipeline(stubRenderer(calls))
    pipe.begin()
    calls.push('world', 'viewmodel')
    pipe.end()
    expect(calls).toEqual(['target:scene', 'clear', 'world', 'viewmodel', 'target:canvas', 'blit'])
  })

  it('starts multisampled at 4x with depth but no depth resolve', () => {
    const pipe = new QualityPipeline(stubRenderer([]))
    expect(pipe.samples).toBe(4)
    expect(pipe.target.depthBuffer).toBe(true)
    expect(pipe.target.resolveDepthBuffer).toBe(false)
  })

  it('changes the MSAA tier by reallocating the target, only on an actual change', () => {
    const pipe = new QualityPipeline(stubRenderer([]))
    let disposed = 0
    pipe.target.addEventListener('dispose', () => disposed++)
    pipe.setSamples(4)
    expect(disposed).toBe(0)
    pipe.setSamples(2)
    expect(pipe.samples).toBe(2)
    expect(disposed).toBe(1)
    pipe.setSamples(4)
    expect(pipe.samples).toBe(4)
    expect(disposed).toBe(2)
  })

  it('tracks the current shading size for the perf meter', () => {
    const pipe = new QualityPipeline(stubRenderer([]))
    pipe.setSize(1765, 993, 1, 0.8)
    expect(pipe.renderWidth).toBe(1412)
    expect(pipe.renderHeight).toBe(794)
    expect(pipe.target.width).toBe(1412)
  })

  it('keeps the blit full-frame with no depth interaction', () => {
    const pipe = new QualityPipeline(stubRenderer([]))
    const quad = (pipe as unknown as { blitScene: THREE.Scene }).blitScene
      .children[0] as THREE.Mesh
    expect(quad.frustumCulled).toBe(false)
    const mat = quad.material as THREE.ShaderMaterial
    expect(mat.depthTest).toBe(false)
    expect(mat.depthWrite).toBe(false)
    expect(mat.uniforms.tSrc.value).toBe(pipe.target.texture)
    expect(mat.fragmentShader).toContain('colorspace_fragment')
  })
})
