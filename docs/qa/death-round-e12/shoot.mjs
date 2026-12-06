// Row E12 death/round-end presentation timing, measured live in the real client.
// A per-frame (rAF) sampler in the page records the banner element, the snapshot's
// roundWinner, the observer state and the local player's alive flag on EVERY rendered
// frame, so the presentation deltas below are frame-exact at the observed headless
// cadence (reported in the summary; headless chrome renders on demand, ~150 ms).
//
// Scenario A (elimination): the bot is force-killed server-side (same shortcut as
// docs/qa/round-flow) -> T wins -> banner appears; the dwell window is measured from
// the first banner frame to the first frame after the restart snap clears the winner
// (expect ~5000 ms, row 1.102 VERIFIED 5.0 s), then the freeze countdown appears.
// Scenario B (death cam): the player is force-killed server-side (same harness
// shortcut; #476 verified the real-kill chase visually, so this run measures the
// WINDOW, not the killer path) -> the death-cam window (expect ~3000 ms,
// mp_dying_time [R], rows 1.89/1.15) and the dying -> roam/chase handover. The
// player's death also eliminates T, so the banner overlaps the death cam exactly as
// in a real round-ending death.
//
// Usage (with `npx vite --port 5173` serving apps/client, stock /ws proxy to :8080):
//   cd apps/server && npx tsx ../../docs/qa/death-round-e12/shoot.mjs
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { startServer } from '../../../apps/server/src/server.ts'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? './shots'
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
const PORT = Number(process.env.PORT ?? 8080)
mkdirSync(OUT, { recursive: true })

const srv = startServer(PORT)
const b = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } })
pg.on('pageerror', (e) => console.log('PAGEERROR', e.message))
const until = async (fn, timeout = 30000) => {
  const t0 = Date.now()
  while (!fn()) {
    if (Date.now() - t0 > timeout) throw new Error('until() timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}
// ?bots=1: exactly one bot (auto-balanced to CT) keeps the sim ticking; god mode keeps
// scenario A deterministic (a solo room never leaves the freeze).
await pg.goto(BASE + '?bots=1')
await pg.waitForTimeout(1500)
await pg.fill('#name', 'Shot')
await pg.click('#create')
await pg.waitForFunction(() => document.getElementById('tcode')?.textContent.trim().length === 5, null, {
  timeout: 15000,
})
const code = (await pg.$eval('#tcode', (el) => el.textContent)).trim()
const room = srv.rooms.get(code)
if (!room) throw new Error(`room ${code} not found on the in-process server`)
await pg.click('#joinT')
await pg.waitForFunction(
  () => window.__duz?.state().snap?.players.some((p) => p.id === window.__duz.state().myId && p.alive),
  null,
  { timeout: 30000 },
)
const myId = await pg.evaluate(() => window.__duz.state().myId)
const me = () => room.game.players.get(myId)
const bot = () => [...room.game.players.values()].find((p) => p.id !== myId)
const god = setInterval(() => {
  const p = me()
  if (p?.alive) p.health = 100
}, 250)

// Per-frame sampler. Runs after the main loop's rAF callback in each frame (registered
// later), so a presentation change made by the render of frame N is visible in sample N.
const startSampler = () =>
  pg.evaluate(() => {
    const my = window.__duz.state().myId
    window.__e12 = []
    window.__e12stop = false
    const rec = () => {
      const fz = document.getElementById('freeze')
      const o = window.__duz.observer()
      const snap = window.__duz.state().snap
      const meSnap = snap?.players.find((p) => p.id === my)
      if (window.__e12stop) return
      window.__e12.push({
        t: performance.now(),
        banner: fz.style.display === 'none' ? '' : fz.textContent,
        winner: snap?.roundWinner ?? null,
        alive: meSnap?.alive ?? null,
        mode: o.mode,
        deathCam: o.deathCam,
        sinceDeath: Math.round(o.sinceDeath * 1000),
      })
      requestAnimationFrame(rec)
    }
    requestAnimationFrame(rec)
  })
const stopSampler = async () => {
  const s = await pg.evaluate(() => {
    window.__e12stop = true
    const out = window.__e12
    window.__e12stop = false // next startSampler re-arms
    return out
  })
  return s
}
const summarize = (label, s) => {
  const dts = s.slice(1).map((f, i) => f.t - s[i].t)
  dts.sort((a, b) => a - b)
  const median = dts.length ? dts[Math.floor(dts.length / 2)] : 0
  const at = (pred) => s.find(pred)?.t ?? null
  const win0 = at((f) => f.winner != null) // first frame the snap carries the winner
  const ban0 = at((f) => /Win!|Draw!/.test(f.banner)) // first frame the banner is up
  const clr0 = win0 == null ? null : (s.find((f) => f.t > win0 && f.winner == null)?.t ?? null) // restart snap
  const banN = ban0 == null ? null : (s.find((f) => f.t > ban0 && !/Win!|Draw!/.test(f.banner))?.t ?? null)
  const dead0 = at((f) => f.alive === false)
  const cam0 = at((f) => f.deathCam)
  const camN = cam0 == null ? null : (s.find((f) => f.t > cam0 && !f.deathCam)?.t ?? null)
  const modes = [...new Set(s.map((f) => f.mode))]
  const ms = (a, z) => (a == null || z == null ? null : Math.round(z - a))
  const r = {
    frames: s.length,
    medianFrameMs: Math.round(median),
    snapWinnerToBannerMs: ms(win0, ban0),
    bannerWindowMs: ms(ban0, banN),
    snapClearToBannerGoneMs: ms(clr0, banN),
    snapDeadToDeathCamMs: ms(dead0, cam0),
    deathCamWindowMs: ms(cam0, camN),
    modesSeen: modes,
  }
  console.log(label, JSON.stringify(r))
  return r
}

// --- Scenario A: elimination -> banner -> dwell -> restart ---
await until(() => room.game.phase === 'live', 20000)
await startSampler()
await pg.waitForTimeout(400) // a few baseline frames
{
  const p = bot()
  p.alive = false
  p.health = 0
}
await until(() => room.game.phase === 'freeze', 15000)
await pg.waitForTimeout(600)
const sA = await stopSampler()
const A = summarize('A_ELIMINATION', sA)
await pg.screenshot({ path: `${OUT}/a-next-round-freeze.png` })

// --- Scenario B: the bot kills me -> death cam -> handover ---
await until(() => room.game.phase === 'live' && me()?.alive, 20000)
await startSampler()
await pg.waitForTimeout(400) // baseline frames
{
  const p = me()
  p.alive = false
  p.health = 0
}
const deadAt = Date.now()
await pg.waitForTimeout(800)
await pg.screenshot({ path: `${OUT}/b-death-cam.png` })
await pg.waitForTimeout(2600)
await pg.screenshot({ path: `${OUT}/b-chase-cam.png` })
await until(() => room.game.phase === 'freeze', 20000)
await until(() => me()?.alive, 10000) // revived at the restart
await pg.waitForTimeout(400)
const sB = await stopSampler()
const B = summarize('B_DEATHCAM', sB)
console.log('B_KILL_TO_RESTART_WALL_MS', Date.now() - deadAt)
await pg.screenshot({ path: `${OUT}/b-after-revive.png` })

await b.close()
srv.stop()
// Loose expectations (headless cadence ~150 ms + transport); this is a measurement
// harness, the unit pins are test/death-round-flow-timing.test.ts + dead-view.test.ts.
const ok = (name, v, lo, hi) => {
  const pass = v != null && v >= lo && v <= hi
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}: ${v} (expect ${lo}..${hi})`)
  return pass
}
let all = true
all &= ok('A snapWinner->banner', A.snapWinnerToBannerMs, 0, 2 * A.medianFrameMs)
all &= ok('A banner window', A.bannerWindowMs, 4200, 5600)
all &= ok('B snapDead->deathCam', B.snapDeadToDeathCamMs, 0, 2 * B.medianFrameMs)
all &= ok('B death-cam window', B.deathCamWindowMs, 2400, 3600)
console.log(all ? 'DONE PASS' : 'DONE FAIL')
process.exit(all ? 0 : 1)
