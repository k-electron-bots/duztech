// Renders the viewmodel screenshots from the real client (offline practice mode).
// Usage (from a dir with playwright-core installed, with `vite` serving apps/client):
//   BASE_URL=http://127.0.0.1:5173/ OUT=./shots CHROME=/usr/bin/google-chrome node shoot.mjs
// Weapons are granted through the in-page Room (harness shortcut). Slot switches, the silencer
// toggle and scope are real key / mouse events; each shot logs the state read back from the snapshot.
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
  window.__newGun = (await import(res.find((u) => /sim\/src\/gun\.ts/.test(u)))).newGun
})
await pg.fill('#name', 'Shot')
await pg.click('#practice')
await pg.waitForTimeout(1000)
await pg.click('#joinCT') // CT spawns with the USP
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
  window.__god = setInterval(() => {
    const p = window.__me()
    if (p?.alive) p.health = 100
  }, 20)
  window.__duz.look(0, 0)
})
const key = async (code) => {
  await pg.evaluate((c) => window.dispatchEvent(new KeyboardEvent('keydown', { code: c })), code)
  await pg.waitForTimeout(700)
}
const setGun = (slot, id) =>
  pg.evaluate(([s, i]) => { window.__me().guns[s] = window.__newGun(i) }, [slot, id])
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
const state = () =>
  pg.evaluate(() => {
    const s = window.__duz.state().snap
    const me = s.players.find((p) => p.id === window.__duz.state().myId)
    return `${me.weapon} silenced=${me.silenced} scoped=${me.scoped} alive=${me.alive}`
  })
const shot = async (name) => {
  console.log(name, await state())
  await pg.screenshot({ path: `${OUT}/${name}.png` })
}

await setGun(2, 'usp')
await pg.waitForTimeout(400)
await shot('1-usp')
await rightClick()
await shot('2-usp-silenced')
await rightClick()
await shot('3-usp-detached')
await setGun(2, 'glock18')
await pg.waitForTimeout(400)
await shot('4-glock')
await setGun(1, 'm4a1')
await key('Digit1')
await shot('5-m4a1')
await rightClick()
await shot('6-m4a1-silenced')
await rightClick()
await shot('7-m4a1-detached')
await setGun(1, 'awp')
await pg.waitForTimeout(400)
await shot('8-awp')
await key('Digit3')
await shot('9-knife')
// scoped AWP: viewmodel hidden, scope overlay shown
await key('Digit1')
await rightClick()
await shot('10-awp-scoped-hidden')
await rightClick() // unscope
// gun against a wall: walk to the wall on the right of the spawn lane, then press into it, to
// check the gun is drawn over it and does not clip
await key('Digit1')
await setGun(1, 'm4a1')
await key('Digit1')
const walk = async (yaw, ms) => {
  await pg.evaluate((y) => window.__duz.look(y, 0), yaw)
  await pg.evaluate(() => window.__duz.keys.add('KeyW'))
  await pg.waitForTimeout(ms)
  await pg.evaluate(() => window.__duz.keys.delete('KeyW'))
  await pg.waitForTimeout(200)
}
await walk(0, 1200)
await walk(-60, 2500)
await shot('11-m4a1-against-wall')
// dead: viewmodel hidden
await pg.evaluate(() => {
  clearInterval(window.__god)
  const p = window.__me()
  p.alive = false
  p.respawnTick = p.respawnTick + 100000
})
await pg.waitForTimeout(800)
await shot('12-dead-hidden')
await b.close()
