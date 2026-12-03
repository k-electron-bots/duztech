import { chromium } from 'playwright-core'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] })
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } })
pg.on('console', m => { if (m.type()==='error') console.log('PAGE ERR', m.text()) })
pg.on('pageerror', e => console.log('PAGEERROR', e.message))
await pg.goto('http://127.0.0.1:5199/')
await pg.waitForTimeout(1500)
const info = await pg.evaluate(async () => {
  const res = performance.getEntriesByType('resource').map(r => r.name)
  const roomUrl = res.find(u => /room\/src\/room\.ts/.test(u))
  const gunUrl = res.find(u => /sim\/src\/gun\.ts/.test(u))
  const rm = await import(roomUrl)
  const orig = rm.Room.prototype.join
  rm.Room.prototype.join = function (...a) { window.__room = this; return orig.apply(this, a) }
  window.__newGun = (await import(gunUrl)).newGun
  return { roomUrl, gunUrl }
})
console.log(info)
await pg.fill('#name', 'Shot')
await pg.click('#practice')
await pg.waitForTimeout(1000); await pg.click('#joinCT'); await pg.waitForTimeout(3000); await pg.screenshot({path:'/tmp/shots/dbg.png'}); console.log(await pg.evaluate(()=>JSON.stringify({st:window.__duz.state().myId, snap: window.__duz.state().snap && {w:window.__duz.state().snap.waiting, players:window.__duz.state().snap.players.map(p=>[p.id,p.team,p.alive,p.bot])}})))
await pg.waitForFunction(() => window.__duz?.state().snap?.players.some(p => p.id === window.__duz.state().myId && p.alive), null, { timeout: 30000 })
await pg.evaluate(() => {
  const r = window.__room, id = window.__duz.state().myId
  r.game.freezeUntilTick = 0
  window.__me = () => r.game.players.get(id)
  setInterval(() => { const p = window.__me(); if (p) { p.health = 100 } }, 20)
})
const key = async (code) => { await pg.evaluate(c => window.dispatchEvent(new KeyboardEvent('keydown', { code: c })), code); await pg.waitForTimeout(500) }
const setGun = (slot, id) => pg.evaluate(([s, i]) => { const p = window.__me(); p.guns[s] = window.__newGun(i) }, [slot, id])
const toggle = async () => { await pg.evaluate(() => { const g = window.__me().guns[window.__me().slot]; g.nextFireTick = 0; g.reloadDoneTick = 0; window.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true })); window.dispatchEvent(new MouseEvent('mouseup', { button: 2, bubbles: true })) }); await pg.waitForTimeout(700) }
const state = () => pg.evaluate(() => { const s = window.__duz.state().snap; const me = s.players.find(p => p.id === window.__duz.state().myId); return `${me.weapon} silenced=${me.silenced} scoped=${me.scoped}` })
const shot = async (name) => { console.log(name, await state()); await pg.screenshot({ path: `/tmp/shots/${name}.png` }) }
await pg.evaluate(() => { window.__duz.look(0, 0) })
// pistol (whichever team spawned with)
await key('Digit2'); const w0 = await state(); console.log('start', w0)
for (const [slot, id] of [[2,'usp']]) await setGun(slot, id)
await pg.waitForTimeout(400)
await shot('1-usp'); await toggle(); await shot('2-usp-silenced'); await toggle(); await shot('3-usp-detached')
await setGun(2, 'glock18'); await pg.waitForTimeout(400); await shot('4-glock')
await setGun(1, 'm4a1'); await key('Digit1'); await shot('5-m4a1'); await toggle(); await shot('6-m4a1-silenced'); await toggle(); await shot('7-m4a1-detached')
await setGun(1, 'awp'); await pg.waitForTimeout(400); await shot('8-awp')
await key('Digit3'); await shot('9-knife')
await key('Digit2'); await shot('10-back-to-pistol-glock')
await b.close()
