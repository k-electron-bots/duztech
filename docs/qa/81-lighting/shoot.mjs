import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? '/tmp/light-shots'
mkdirSync(OUT, { recursive: true })
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })

async function session(quality, names) {
  const pg = await b.newPage({ viewport: { width: 1280, height: 720 } })
  pg.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await pg.addInitScript((q) => localStorage.setItem('duzShadowQuality', q), quality)
  await pg.goto(BASE)
  await pg.waitForTimeout(1500)
  await pg.evaluate(async () => {
    const res = performance.getEntriesByType('resource').map((r) => r.name)
    const rm = await import(res.find((u) => /room\/src\/room\.ts/.test(u)))
    const orig = rm.Room.prototype.join
    rm.Room.prototype.join = function (...a) { window.__room = this; return orig.apply(this, a) }
  })
  await pg.fill('#name', 'Shot')
  await pg.click('#practice')
  await pg.waitForTimeout(1000)
  await pg.click('#joinCT')
  await pg.waitForFunction(() => window.__duz?.state().snap != null && window.__room, null, { timeout: 30000 })
  await pg.evaluate(() => { window.__room.game.freezeUntilTick = 0 })
  await pg.waitForTimeout(2500)
  await pg.evaluate(() => window.__duz.look(0, 0))
  await pg.waitForTimeout(400)
  await pg.screenshot({ path: `${OUT}/${names[0]}.png` })
  console.log(names[0], await pg.evaluate(() => JSON.stringify(window.__duz.state().yaw ?? 'n/a')))
  await pg.evaluate(() => window.__duz.look(Math.PI / 2, 0))
  await pg.waitForTimeout(400)
  await pg.screenshot({ path: `${OUT}/${names[1]}.png` })
  console.log(names[1])
  await pg.close()
}
await session('high', ['1-high-east', '2-high-south'])
await session('off', ['3-off-east', '4-off-south'])
await b.close()
console.log('DONE')
