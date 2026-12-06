// Lighting QA shots from the real client, in a real hosted room.
// Usage (from a dir where playwright-core resolves, with `npx vite --port 5173` serving
// apps/client and its stock /ws proxy to :8080):
//   cd apps/server && npx tsx ../../docs/qa/81-lighting/shoot.mjs
// The script starts the game server in-process (PORT env, default 8080), creates one room per
// session through the real UI (Create room -> Join Blue) and skips the freeze server-side
// through the in-process Room (harness shortcut).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { startServer } from '../../../apps/server/src/server.ts'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? '/tmp/light-shots'
const PORT = Number(process.env.PORT ?? 8080)
mkdirSync(OUT, { recursive: true })

const srv = startServer(PORT)
const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

async function session(quality, names) {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 } })
  pg.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await pg.addInitScript((q) => localStorage.setItem('duzShadowQuality', q), quality)
  // ?bots=1: exactly one bot keeps the sim ticking (a solo room never leaves the freeze) while
  // god mode below keeps the session deterministic (no death, no round end).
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
  await pg.click('#joinCT')
  await pg.waitForFunction(() => window.__duz?.state().snap != null, null, { timeout: 30000 })
  room.game.freezeUntilTick = 0 // harness shortcut: skip the freeze for a still scene
  const myId = await pg.evaluate(() => window.__duz.state().myId)
  const god = setInterval(() => {
    const p = room.game.players.get(myId)
    if (p?.alive) p.health = 100 // the one bot may engage; never die mid-run
  }, 20)
  await pg.waitForTimeout(2500)
  await pg.evaluate(() => window.__duz.look(0, 0))
  await pg.waitForTimeout(400)
  await pg.screenshot({ path: `${OUT}/${names[0]}.png` })
  console.log(names[0], await pg.evaluate(() => JSON.stringify(window.__duz.state().yaw ?? 'n/a')))
  await pg.evaluate(() => window.__duz.look(Math.PI / 2, 0))
  await pg.waitForTimeout(400)
  await pg.screenshot({ path: `${OUT}/${names[1]}.png` })
  console.log(names[1])
  clearInterval(god)
  await pg.close()
}
await session('high', ['1-high-east', '2-high-south'])
await session('off', ['3-off-east', '4-off-south'])
await b.close()
srv.stop()
console.log('DONE')
