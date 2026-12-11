/**
 * Dependency-free behavior-cloning trainer for the policy MLP (tanh hidden layers, linear output). Adam, minibatch.
 * Loss per output group: squared error on the continuous outputs 0-3, logistic loss on the bernoulli logits 4-8,
 * softmax cross-entropy on the 3 slot logits 9-11. Deterministic given the seed.
 */
import { FEATURES, OUTPUTS, type Weights, rng } from './policy'
import { OBS_VERSION } from './obs'
import type { Sample } from './bcrecord'

const at = <T>(a: T[], i: number): T => a[i] as T
const sig = (x: number) => 1 / (1 + Math.exp(-x))

export function initWeights(seed: number, hidden: number[]): Weights {
  const r = rng(seed)
  const sizes = [FEATURES, ...hidden, OUTPUTS]
  const layers: Weights['layers'] = []
  for (let l = 0; l < sizes.length - 1; l++) {
    const i = sizes[l] as number
    const o = sizes[l + 1] as number
    const scale = Math.sqrt(1 / i)
    layers.push({
      w: Array.from({ length: o }, () => Array.from({ length: i }, () => (r() * 2 - 1) * scale)),
      b: new Array<number>(o).fill(0),
      act: l === sizes.length - 2 ? 'none' : 'tanh',
    })
  }
  return { version: 1, obsVersion: OBS_VERSION, layers }
}

/** Loss and the gradient of the loss w.r.t. the output pre-activations, for one sample. */
export function lossAndGrad(out: number[], y: number[]): { loss: number; g: number[] } {
  const g = new Array<number>(OUTPUTS).fill(0)
  let loss = 0
  for (let k = 0; k < 4; k++) {
    const d = (out[k] as number) - (y[k] as number)
    loss += 0.5 * d * d
    g[k] = d
  }
  for (let k = 4; k < 9; k++) {
    const p = sig(out[k] as number)
    const t = y[k] as number
    loss += -(t * Math.log(p + 1e-9) + (1 - t) * Math.log(1 - p + 1e-9))
    g[k] = p - t
  }
  const m = Math.max(out[9] as number, out[10] as number, out[11] as number)
  const e = [9, 10, 11].map((k) => Math.exp((out[k] as number) - m))
  const z = at(e, 0) + at(e, 1) + at(e, 2)
  for (let j = 0; j < 3; j++) {
    const p = (e[j] as number) / z
    const t = y[9 + j] as number
    loss += -t * Math.log(p + 1e-9)
    g[9 + j] = p - t
  }
  return { loss, g }
}

interface Grad {
  w: number[][][]
  b: number[][]
}

function forwardCache(w: Weights, x: number[]) {
  const acts: number[][] = [x]
  for (const l of w.layers) {
    const v = acts[acts.length - 1] as number[]
    acts.push(
      l.b.map((bias, o) => {
        let s = bias
        const row = l.w[o] as number[]
        for (let i = 0; i < v.length; i++) s += (row[i] as number) * (v[i] as number)
        return l.act === 'tanh' ? Math.tanh(s) : s
      }),
    )
  }
  return acts
}

export function meanLoss(w: Weights, data: Sample[]): number {
  let s = 0
  for (const d of data) {
    const acts = forwardCache(w, d.x)
    s += lossAndGrad(acts[acts.length - 1] as number[], d.y).loss
  }
  return data.length ? s / data.length : 0
}

export interface TrainOpts {
  seed: number
  epochs: number
  batch?: number
  lr?: number
  hidden?: number[]
  /** Per-sample loss weight (judge 12-10: firefight-weighted teacher mix for bc-v2). The sample's gradient scales by it; reported losses stay unweighted for comparability. */
  weight?: (d: Sample) => number
}

export function trainBC(data: Sample[], o: TrainOpts): { weights: Weights; losses: number[] } {
  const w = initWeights(o.seed, o.hidden ?? [64])
  const r = rng(o.seed ^ 0xabcdef)
  const lr = o.lr ?? 0.003
  const batch = o.batch ?? 64
  const zero = (): Grad => ({
    w: w.layers.map((l) => l.w.map((row) => row.map(() => 0))),
    b: w.layers.map((l) => l.b.map(() => 0)),
  })
  const m = zero()
  const v = zero()
  let step = 0
  const losses: number[] = []
  const idx = data.map((_, i) => i)
  for (let ep = 0; ep < o.epochs; ep++) {
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      const t = idx[i] as number
      idx[i] = idx[j] as number
      idx[j] = t
    }
    for (let s = 0; s < idx.length; s += batch) {
      const gr = zero()
      const n = Math.min(batch, idx.length - s)
      for (let k = 0; k < n; k++) {
        const d = data[idx[s + k] as number] as Sample
        const acts = forwardCache(w, d.x)
        const wt = o.weight?.(d) ?? 1
        let delta = lossAndGrad(acts[acts.length - 1] as number[], d.y).g
        if (wt !== 1) delta = delta.map((x) => x * wt)
        for (let l = w.layers.length - 1; l >= 0; l--) {
          const layer = at(w.layers, l)
          const inp = acts[l] as number[]
          const gw = at(gr.w, l)
          const gb = at(gr.b, l)
          const prevDelta = new Array<number>(inp.length).fill(0)
          for (let o2 = 0; o2 < delta.length; o2++) {
            const dv = delta[o2] as number
            gb[o2] = (gb[o2] as number) + dv
            const row = layer.w[o2] as number[]
            const grow = gw[o2] as number[]
            for (let i2 = 0; i2 < inp.length; i2++) {
              grow[i2] = (grow[i2] as number) + dv * (inp[i2] as number)
              prevDelta[i2] = (prevDelta[i2] as number) + dv * (row[i2] as number)
            }
          }
          if (l > 0) delta = prevDelta.map((p, i2) => p * (1 - (inp[i2] as number) ** 2))
        }
      }
      step++
      const c1 = 1 - 0.9 ** step
      const c2 = 1 - 0.999 ** step
      const upd = (p: number, g: number, mm: number[], vv: number[], i: number) => {
        const gn = g / n
        mm[i] = 0.9 * (mm[i] as number) + 0.1 * gn
        vv[i] = 0.999 * (vv[i] as number) + 0.001 * gn * gn
        return p - (lr * ((mm[i] as number) / c1)) / (Math.sqrt((vv[i] as number) / c2) + 1e-8)
      }
      w.layers.forEach((layer, l) => {
        layer.w.forEach((row, o2) => {
          const mrow = at(at(m.w, l), o2)
          const vrow = at(at(v.w, l), o2)
          const grow = at(at(gr.w, l), o2)
          for (let i2 = 0; i2 < row.length; i2++)
            row[i2] = upd(row[i2] as number, grow[i2] as number, mrow, vrow, i2)
        })
        layer.b.forEach((_, o2) => {
          layer.b[o2] = upd(
            layer.b[o2] as number,
            at(gr.b, l)[o2] as number,
            m.b[l] as number[],
            v.b[l] as number[],
            o2,
          )
        })
      })
    }
    losses.push(meanLoss(w, data))
  }
  return { weights: w, losses }
}
