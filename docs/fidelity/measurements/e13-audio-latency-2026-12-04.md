# E13 raw reading: Web Audio output latency, 2026-12-04

Row E13 (docs/fidelity-coverage.md List 4). Raw capture for the ledger entry;
re-run any time via a fresh AudioContext in the page, or via the
`audioLatency()` debug hook on builds that include it.

## Method

Cloud browser (desktop Chrome, Linux), page https://duztech.onrender.com/
(deploy of main at that date). In-page:

    const ctx = new AudioContext()
    ({ state: ctx.state, sampleRate: ctx.sampleRate,
       baseLatencyMs: ctx.baseLatency * 1000,
       outputLatencyMs: ctx.outputLatency * 1000 })

## Reading

    state:           "running"
    sampleRate:      48000
    baseLatencyMs:   10
    outputLatencyMs: 0
    totalMs:         10

## Caveats

- outputLatency 0 on desktop Chrome may mean the platform does not report it;
  treat the 10 ms total as a LOWER BOUND for hardware output latency, not a
  measured hardware figure. Bluetooth audio and other OSes can add much more;
  each platform needs its own reading.
- One reading, one platform, one moment in time. baseLatency can vary with
  sample rate and browser audio backend.
- Judge guide: <~50 ms output latency. This reading passes with headroom on
  this platform only.
