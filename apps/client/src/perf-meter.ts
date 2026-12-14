export const PERF_WINDOW_MS = 15_000
const MAX_SAMPLES = 5_000

export function perfMeterEnabled(search: string): boolean {
  return new URLSearchParams(search).get('perf') === '1'
}

export interface FrameTiming {
  interval: number
  sim: number
  submit: number
}

export interface TimingStats {
  p50: number
  p95: number
  p99: number
}

function percentiles(values: number[]): TimingStats {
  values.sort((a, b) => a - b)
  const at = (p: number) => values[Math.ceil(values.length * p) - 1] ?? 0
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99) }
}

export function summarizeFrames(samples: readonly FrameTiming[]) {
  const elapsed = samples.reduce((sum, sample) => sum + sample.interval, 0)
  return {
    count: samples.length,
    elapsed,
    fps: elapsed > 0 ? (1000 * samples.length) / elapsed : 0,
    over33: samples.filter((sample) => sample.interval > 33).length,
    frame: percentiles(samples.map((sample) => sample.interval)),
    sim: percentiles(samples.map((sample) => sample.sim)),
    submit: percentiles(samples.map((sample) => sample.submit)),
  }
}

export type FrameStats = ReturnType<typeof summarizeFrames>

export class FrameCapture {
  private prev: number | undefined
  private frames: FrameTiming[] = []
  private duration = 0
  private finished: FrameStats | undefined
  state: 'armed' | 'running' | 'done' = 'armed'

  reset(): void {
    this.prev = undefined
    this.frames = []
    this.duration = 0
    this.finished = undefined
    this.state = 'armed'
  }

  record(now: number, active: boolean, sim: number, submit: number): void {
    if (this.state === 'done') return
    if (!active) {
      if (this.state === 'running' && this.frames.length > 0) this.state = 'done'
      this.prev = undefined
      return
    }
    const before = this.prev
    this.prev = now
    this.state = 'running'
    if (before === undefined || now <= before) return
    const interval = now - before
    this.frames.push({ interval, sim, submit })
    this.duration += interval
    if (this.duration >= PERF_WINDOW_MS || this.frames.length >= MAX_SAMPLES) this.state = 'done'
  }

  get done(): boolean {
    return this.state === 'done'
  }

  get elapsed(): number {
    return this.duration
  }

  summary() {
    if (this.state !== 'done') return summarizeFrames(this.frames)
    this.finished ??= summarizeFrames(this.frames)
    return this.finished
  }
}

interface PerfContext {
  build: string
  viewport: string
  backing: string
  endBacking?: string
  dpr: number
  userAgent: string
  adapter: string
  quality?: string
}

export function captureWindowLabel(elapsed: number): string {
  const seconds = (elapsed / 1000).toFixed(1)
  return elapsed < PERF_WINDOW_MS
    ? `Partial capture (ended early): ${seconds} s of 15 s target.`
    : `Capture complete: ${seconds} s (15 s target).`
}

export function formatPerfSummary(context: PerfContext, data: FrameStats) {
  const timing = ({ p50, p95, p99 }: TimingStats) =>
    `${p50.toFixed(1)} / ${p95.toFixed(1)} / ${p99.toFixed(1)} ms`
  return [
    `Duztech frame capture | build ${context.build}`,
    `Viewport CSS: ${context.viewport}; canvas backing: ${context.backing}${context.endBacking ? ` to ${context.endBacking}` : ''}; DPR: ${context.dpr}`,
    `Full browser user agent: ${context.userAgent}`,
    captureWindowLabel(data.elapsed),
    `WebGL renderer: ${context.adapter}`,
    ...(context.quality ? [`Adaptive quality: ${context.quality}`] : []),
    `${data.count} animation callback intervals; ${data.fps.toFixed(1)} callback FPS; ${data.over33} over 33 ms`,
    `p50 / p95 / p99 animation callback interval: ${timing(data.frame)}`,
    `p50 / p95 / p99 CPU command/prediction: ${timing(data.sim)}`,
    `p50 / p95 / p99 CPU draw submission: ${timing(data.submit)}`,
    'Callback intervals are not completed or presented GPU frames. CPU times are not GPU completion or server tick measurements.',
  ].join('\n')
}

/** Created only on an explicit diagnostic link. No network, storage or automatic clipboard writes.
 * `quality` reports the live adaptive-quality level (scale/MSAA/changes) at format time. */
export function createPerfMeter(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  build: string,
  quality?: () => string,
) {
  const capture = new FrameCapture()
  const root = document.createElement('aside')
  root.id = 'perf-meter'
  root.setAttribute('aria-label', 'Frame meter')
  root.style.cssText =
    'position:fixed;z-index:30;bottom:42px;left:50%;transform:translateX(-50%);padding:8px;background:#111e;color:white;border:1px solid #888;border-radius:5px;font:12px/1.4 monospace;max-width:min(455px,90vw);pointer-events:none'
  const status = document.createElement('div')
  const controls = document.createElement('div')
  controls.style.cssText = 'pointer-events:auto;margin-top:5px'
  const copy = document.createElement('button')
  copy.type = 'button'
  copy.textContent = 'Copy summary'
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'Capture again'
  const text = document.createElement('textarea')
  text.readOnly = true
  text.hidden = true
  text.rows = 7
  text.setAttribute('aria-label', 'Frame capture summary')
  text.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin-top:5px'
  controls.append(copy, retry)
  root.append(status, controls)
  controls.append(text)
  document.body.append(root)
  let context: PerfContext | undefined
  let nextUpdate = 0
  let current = ''
  let copied = false
  let reveal = false
  let captureViewport = ''
  const viewport = () => `${innerWidth}×${innerHeight}`
  const backing = () => `${canvas.width}×${canvas.height}`
  function readContext(): PerfContext {
    let adapter = 'not exposed by browser'
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      if (ext) adapter = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
    } catch {
      // Privacy or GPU policy may hide the renderer; frame stats remain usable.
    }
    return {
      build,
      viewport: viewport(),
      backing: backing(),
      dpr: devicePixelRatio,
      userAgent: navigator.userAgent,
      adapter,
    }
  }
  const dims = () => `${viewport()}|${devicePixelRatio}`
  function render(now: number) {
    const locked = document.pointerLockElement === canvas
    nextUpdate = now + 500
    const data = capture.state === 'done' ? capture.summary() : undefined
    if (data?.count && context) {
      // Read the level at format time so the summary shows where the controller ended the
      // capture, not where it started.
      if (quality) context.quality = quality()
      current = formatPerfSummary(context, data)
    }
    controls.hidden = locked || capture.state !== 'done'
    text.hidden = !reveal || controls.hidden
    text.style.display = text.hidden ? 'none' : 'block'
    copy.disabled = !current
    copy.textContent = copied ? 'Copied' : 'Copy summary'
    if (data)
      status.textContent = `${captureWindowLabel(data.elapsed)} ${data.fps.toFixed(1)} callback FPS, p95 ${data.frame.p95.toFixed(1)} ms. ${locked ? 'Press Esc to copy.' : 'Copy the summary to share it.'}`
    else if (capture.state === 'running')
      status.textContent = `Capturing frames… ${(capture.elapsed / 1000).toFixed(1)} / 15 s`
    else
      status.textContent =
        'Frame meter: begins when you are alive with the mouse locked. Play normally for 15 seconds.'
  }
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(current)
      copied = true
    } catch {
      reveal = true
      text.value = current
    }
    render(performance.now())
    if (reveal) text.select()
  }
  retry.onclick = () => {
    capture.reset()
    current = ''
    copied = false
    reveal = false
    context = undefined
    captureViewport = ''
    render(performance.now())
  }
  // A hidden tab can stop rAF altogether, so end before sampling the return gap.
  const end = () => {
    capture.record(performance.now(), false, 0, 0)
    render(performance.now())
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) end()
  })
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== canvas) end()
  })
  render(performance.now())
  return {
    record(now: number, active: boolean, sim: number, submit: number) {
      if (capture.done) return
      if (active && (!context || (capture.elapsed === 0 && dims() !== captureViewport))) {
        context = readContext()
        captureViewport = dims()
      }
      const sameViewport = active && dims() === captureViewport
      if (sameViewport && context) {
        const currentBacking = backing()
        context.endBacking = currentBacking !== context.backing ? currentBacking : undefined
      }
      capture.record(now, sameViewport, sim, submit)
      if (now >= nextUpdate || capture.done) render(now)
    },
  }
}
