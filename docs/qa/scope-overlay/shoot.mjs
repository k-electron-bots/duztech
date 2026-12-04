// Scoped-AWP overlay screenshots from the real client (offline practice mode).
// Pattern from docs/qa/2i-viewmodel/shoot.mjs: vite serves apps/client; run from a dir with
// playwright-core installed.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? '/tmp/scope-shots'
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
mkdirSync(OUT, { recursive: true })

const b = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } }) // 16:9 base run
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
  window.__newGun = (await import(res.find((u) => /sim\/src\/gun\.ts/.test(u)))).newGun
})
await pg.fill('#name', 'Shot')
await pg.click('#practice')
await pg.waitForTimeout(1000)
await pg.click('#joinCT')
await pg.waitForFunction(
  () => window.__duz?.state().snap?.players.some((p) => p.id === window.__duz.state().myId && p.alive),
  null,
  { timeout: 30000 },
)
await pg.evaluate(() => {
  const r = window.__room
  const id = window.__duz.state().myId
  r.game.freezeUntilTick = 0
  window.__me = () => r.game.players.get(id)
  window.__duz.look(0, 0)
})
const setGun = (slot, id) => pg.evaluate(([s, i]) => { window.__me().guns[s] = window.__newGun(i) }, [slot, id])
const rightClick = async () => {
  await pg.evaluate(() => {
    const g = window.__me().guns[window.__me().slot]
    g.nextFireTick = 0
    g.reloadDoneTick = 0
    window.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }))
    window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true }))
  })
  await pg.waitForTimeout(700)
}
const key = async (code) => {
  await pg.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keydown', { code: c })), code)
  await pg.waitForTimeout(700)
}
const state = () =>
  pg.evaluate(() => {
    const s = window.__duz.state().snap
    const me = s.players.find((p) => p.id === window.__duz.state().myId)
    return `scoped=${me.scoped} fov=${Math.round(window.__duz.state().diag?.fov ?? 0)}`
  })
const shot = async (name) => {
  console.log(name, await state())
  await pg.screenshot({ path: `${OUT}/${name}.png` })
}

await setGun(1, 'awp')
await key('Digit1')
await pg.waitForTimeout(2000) // let the 1.45 s deploy + 1.0 s scope lock expire
await shot('1-unscoped')
await rightClick()
await shot('2-scoped-fov40')
await rightClick()
await shot('3-scoped-fov10')
await rightClick()
await shot('4-unscoped-again')

// Aspect-ratio sweep (PR #83 review): the overlay must stay a screen-height circle with a full
// black surround on 4:3 and 21:9. Scope back in and re-shoot at both viewports.
await rightClick()
for (const [tag, vp] of [
  ['43', { width: 1024, height: 768 }],
  ['219', { width: 2560, height: 1080 }],
]) {
  await pg.setViewportSize(vp)
  await pg.waitForTimeout(400)
  await shot(`5-scoped-fov40-${tag}`)
}
await b.close()
console.log('DONE')
