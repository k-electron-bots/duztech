// Round-flow screenshots from the real client (offline practice mode, the same Room as online).
// Usage (dir with playwright-core, vite serving apps/client):
//   BASE_URL=http://127.0.0.1:5173/ OUT=./shots CHROME=/usr/bin/google-chrome node shoot.mjs
// HARNESS SHORTCUT: eliminations are forced by flipping sim `alive` flags in the in-page Room;
// the screenshots show what the client renders from the resulting real snapshots.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? './shots'
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
mkdirSync(OUT, { recursive: true })
const b = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } })
pg.on('pageerror', (e) => console.log('PAGEERROR', e.message))
await pg.goto(BASE)
await pg.waitForTimeout(1500)
await pg.evaluate(async () => {
  const res = performance.getEntriesByType('resource').map((r) => r.name)
  const rm = await import(res.find((u) => /room\/src\/room\.ts/.test(u)))
  const orig = rm.Room.prototype.join
  rm.Room.prototype.join = function (...a) {
    window.__room = this
    return orig.apply(this, a)
  }
})
await pg.fill('#name', 'Shot')
await pg.click('#practice')
await pg.waitForTimeout(1000)
await pg.click('#joinT')
const info = () =>
  pg.evaluate(() => {
    const r = window.__room.game
    const me = r.players.get(window.__duz.state().myId)
    return { phase: r.phase, tick: r.tick, freezeUntil: r.freezeUntilTick, winner: r.roundWinner, score: r.score, alive: me?.alive, pos: me && [...me.move.pos].map(Math.round), top: document.getElementById('top').textContent, banner: document.getElementById('freeze').textContent, dead: document.getElementById('dead').style.display, deadText: document.getElementById('dead').textContent, hp: document.getElementById('hp').textContent, ammo: document.getElementById('ammo').textContent, cross: document.getElementById('cross').style.display }
  })
// 1. frozen round start
await pg.waitForFunction(() => window.__room?.game.phase === 'freeze' && window.__room.game.players.get(window.__duz.state().myId)?.alive, null, { timeout: 30000 })
await pg.waitForTimeout(1200)
await pg.keyboard.down('KeyW')
await pg.evaluate(() => window.__duz.keys.add('KeyW'))
await pg.waitForTimeout(800)
const f1 = await info()
console.log('FROZEN', JSON.stringify(f1))
await pg.screenshot({ path: `${OUT}/1-frozen-start.png` })
await pg.evaluate(() => window.__duz.keys.delete('KeyW'))
// 2. spectate: kill me mid-round
await pg.waitForFunction(() => window.__room.game.phase === 'live', null, { timeout: 15000 })
await pg.evaluate(() => {
  const g = window.__room.game
  const me = g.players.get(window.__duz.state().myId)
  me.alive = false
  me.health = 0
})
await pg.waitForTimeout(1200)
console.log('DEATHCAM', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/2a-death-cam.png` })
await pg.waitForTimeout(4500)
console.log('CHASE', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/2b-chase-cam.png` })
// 3. round end: wipe CT
await pg.evaluate(() => {
  for (const p of window.__room.game.players.values()) if (p.team === 'CT') { p.alive = false; p.health = 0 }
})
await pg.waitForTimeout(1000)
console.log('ROUNDEND', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/3-round-end.png` })
const t0 = Date.now()
await pg.waitForFunction(() => window.__room.game.phase === 'freeze', null, { timeout: 8000 })
console.log('DWELL_WALL_MS (from ~1.0s in)', Date.now() - t0)
await pg.waitForTimeout(500)
console.log('NEXT_ROUND', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/4-next-round-freeze.png` })
await b.close()
