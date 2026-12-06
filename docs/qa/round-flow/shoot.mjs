// Round-flow screenshots from the real client, in a real hosted room.
// Usage (from a dir where playwright-core resolves, with `npx vite --port 5173` serving
// apps/client and its stock /ws proxy to :8080):
//   cd apps/server && npx tsx ../../docs/qa/round-flow/shoot.mjs
// The script starts the game server in-process (PORT env, default 8080) and creates the room
// through the real UI (Create room -> Join Red).
// HARNESS SHORTCUT: eliminations are forced by flipping sim `alive` flags server-side in the
// in-process Room; the screenshots show what the client renders from the resulting real
// snapshots.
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
// Node-side poll for server-room conditions (the page only ever sees snapshots).
const until = async (fn, timeout = 30000) => {
  const t0 = Date.now()
  while (!fn()) {
    if (Date.now() - t0 > timeout) throw new Error('until() timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}
await pg.goto(BASE)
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
const myId = await pg.evaluate(() => window.__duz.state().myId)
const me = () => room.game.players.get(myId)
const info = async () => {
  const g = room.game
  const p = me()
  const dom = await pg.evaluate(() => ({
    top: document.getElementById('top').textContent,
    banner: document.getElementById('freeze').textContent,
    dead: document.getElementById('dead').style.display,
    deadText: document.getElementById('dead').textContent,
    hp: document.getElementById('hp').textContent,
    ammo: document.getElementById('ammo').textContent,
    cross: document.getElementById('cross').style.display,
  }))
  return {
    phase: g.phase,
    tick: g.tick,
    freezeUntil: g.freezeUntilTick,
    winner: g.roundWinner,
    score: g.score,
    alive: p?.alive,
    pos: p && [...p.move.pos].map(Math.round),
    ...dom,
  }
}
// 1. frozen round start
await until(() => room.game.phase === 'freeze' && me()?.alive)
await pg.waitForFunction(() => window.__duz?.state().snap != null, null, { timeout: 30000 })
await pg.waitForTimeout(1200)
await pg.keyboard.down('KeyW')
await pg.evaluate(() => window.__duz.keys.add('KeyW'))
await pg.waitForTimeout(800)
const f1 = await info()
console.log('FROZEN', JSON.stringify(f1))
await pg.screenshot({ path: `${OUT}/1-frozen-start.png` })
await pg.evaluate(() => window.__duz.keys.delete('KeyW'))
// 2. spectate: kill me mid-round
await until(() => room.game.phase === 'live', 15000)
{
  const p = me()
  p.alive = false
  p.health = 0
}
await pg.waitForTimeout(1200)
console.log('DEATHCAM', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/2a-death-cam.png` })
await pg.waitForTimeout(4500)
console.log('CHASE', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/2b-chase-cam.png` })
// 3. round end: wipe CT
for (const p of room.game.players.values())
  if (p.team === 'CT') {
    p.alive = false
    p.health = 0
  }
await pg.waitForTimeout(1000)
console.log('ROUNDEND', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/3-round-end.png` })
const t0 = Date.now()
await until(() => room.game.phase === 'freeze', 8000)
console.log('DWELL_WALL_MS (from ~1.0s in)', Date.now() - t0)
await pg.waitForTimeout(500)
console.log('NEXT_ROUND', JSON.stringify(await info()))
await pg.screenshot({ path: `${OUT}/4-next-round-freeze.png` })
await b.close()
srv.stop()
console.log('DONE')
