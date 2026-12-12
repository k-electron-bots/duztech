/**
 * QualityPipeline: the render path that lets quality move at runtime. The world and
 * viewmodel draw into an offscreen multisampled target, then a fullscreen blit
 * (with the linear-to-sRGB output conversion the direct canvas path used to do per
 * material) presents that target at native canvas size.
 *
 * Why a target instead of the canvas: a WebGL context's own MSAA is fixed at creation,
 * so canvas antialias cannot change tier at runtime. A render target's sample count is
 * just a reallocation, and its size is the render-scale knob. The canvas keeps no MSAA
 * of its own (antialias: false); DOM HUD layers never pass through here, so text, the
 * crosshair and the radar stay native-res at every level.
 */
import * as THREE from 'three'

/** The two renderer operations the pipeline drives (a stub in tests). */
export interface TargetRenderer {
  setRenderTarget(target: THREE.WebGLRenderTarget | null): void
  clear(): void
  render(scene: THREE.Scene, camera: THREE.Camera): void
}

const BLIT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

// The scene renders into the target in the linear working space (three r170:
// render-target draws skip the output color-space conversion); this pass samples that
// texture and applies the same sRGB output conversion the direct-to-canvas path used.
const BLIT_FRAG = /* glsl */ `
uniform sampler2D tSrc;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tSrc, vUv);
  // colorspace_pars_fragment is already in three's fragment prefix; including it here
  // would duplicate its function definitions and fail the compile.
  #include <colorspace_fragment>
}
`

export function targetSize(cssW: number, cssH: number, pixelRatio: number, scale: number) {
  return {
    width: Math.max(1, Math.round(cssW * pixelRatio * scale)),
    height: Math.max(1, Math.round(cssH * pixelRatio * scale)),
  }
}

export class QualityPipeline {
  readonly target: THREE.WebGLRenderTarget
  private readonly blitScene = new THREE.Scene()
  private readonly blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly material: THREE.ShaderMaterial
  /** Current shading resolution in device pixels, for the perf meter. */
  renderWidth = 0
  renderHeight = 0

  constructor(
    private readonly renderer: TargetRenderer,
    samples: 2 | 4 = 4,
  ) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      samples,
      depthBuffer: true,
      // Nothing samples the target's depth; skipping the depth resolve saves a blit.
      resolveDepthBuffer: false,
    })
    this.material = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERT,
      fragmentShader: BLIT_FRAG,
      uniforms: { tSrc: { value: this.target.texture } },
      depthTest: false,
      depthWrite: false,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
    quad.frustumCulled = false
    this.blitScene.add(quad)
  }

  /** Resize the shading target from the CSS viewport, backing pixel ratio and scale. */
  setSize(cssW: number, cssH: number, pixelRatio: number, scale: number): void {
    const { width, height } = targetSize(cssW, cssH, pixelRatio, scale)
    if (width !== this.target.width || height !== this.target.height)
      this.target.setSize(width, height)
    this.renderWidth = width
    this.renderHeight = height
  }

  /** Change the MSAA tier. Disposing forces three to reallocate the multisampled
   * framebuffer with the new sample count on the next bind (three r170 only creates it
   * on first use). One-time hitch, absorbed by the controller's settle window. */
  setSamples(samples: 2 | 4): void {
    if (samples === this.target.samples) return
    this.target.samples = samples
    this.target.dispose()
  }

  get samples(): number {
    return this.target.samples
  }

  /** Bind the target and clear it; the world and viewmodel passes follow. */
  begin(): void {
    this.renderer.setRenderTarget(this.target)
    this.renderer.clear()
  }

  /** Unbind and present the target to the canvas at its native size. */
  end(): void {
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.blitScene, this.blitCamera)
  }
}
