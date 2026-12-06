// Scoped-AWP overlay screenshots from the real client, in a real hosted room.
// Usage (from a dir where playwright-core resolves, with `npx vite --port 5173` serving
// apps/client and its stock /ws proxy to :8080):
//   cd apps/server && npx tsx ../../docs/qa/scope-overlay/shoot.mjs
// The script starts the game server in-process (PORT env, default 8080), creates the room
// through the real UI (Create room -> Join Blue) and grants the AWP server-side through the
// in-process Room (harness shortcut). Scope clicks and slot keys are real input events; each
// shot logs the state read back from the snapshot.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { startServer } from '../../../apps/server/src/server.ts'
import { newGun } from '../../../packages/sim/src/gun.ts'

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173/'
const OUT = process.env.OUT ?? '/tmp/scope-shots'
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
const PORT = Number(process.env.PORT ?? 8080)
mkdirSync(OUT, { recursive: true })

const srv = startServer(PORT)
const b = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } }) // 16:9 base run
pg.on('pageerror', (e) => console.log('PAGEERROR', e.message))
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
await pg.click('#joinCT') // CT spawns with the USP
await pg.waitForFunction(
  () => window.__duz?.state().snap?.players.some((p) => p.id === window.__duz.state().myId && p.alive),
  null,
  { timeout: 30000 },
)
const myId = await pg.evaluate(() => window.__duz.state().myId)
const me = () => room.game.players.get(myId)
// Node-side poll for server-room conditions (the page only ever sees snapshots).
const until = async (fn, timeout = 30000) => {
  const t0 = Date.now()
  while (!fn()) {
    if (Date.now() - t0 > timeout) throw new Error('until() timeout')
    await new Promise((r) => setTimeout(r, 50))
  }
}
// Zoom and fire are refused until the active gun's deploy + secondary locks expire; with the
// transport in the loop a fixed wait is not enough, so poll the server-side gun state.
const settled = () => {
  const g = me().guns[me().slot]
  return g && room.game.tick >= g.deployUntilTick && room.game.tick >= g.nextSecondaryTick
}
room.game.freezeUntilTick = 0 // harness shortcut: skip the freeze so scope input lands at once
const god = setInterval(() => {
  const p = me()
  if (p?.alive) p.health = 100 // the one bot may engage; never die mid-run
}, 20)
// With the transport in the loop (and a slow headless frame rate), a click lands in the snapshot
// a beat later: wait for the expected player state instead of a fixed delay.
const waitSnapMe = (want) =>
  pg.waitForFunction(
    (w) => {
      const m = (window.__duz.state().snap?.players ?? []).find((p) => p.id === window.__duz.state().myId)
      if (!m) return false
      if (w.weapon !== undefined && m.weapon !== w.weapon) return false
      if (w.scoped !== undefined && m.scoped !== w.scoped) return false
      return true
    },
    want,
    { timeout: 15000 },
  )
await pg.evaluate(() => window.__duz.look(0, 0))
const setGun = async (slot, id) => {
  me().guns[slot] = newGun(id)
  // The grant is server-side now: wait for the snapshot's inv mask to show the slot before any
  // slot key, or the client's heldSlots() gate swallows the switch.
  await pg.waitForFunction(
    (s) => {
      const m = window.__duz.state().snap?.players.find((p) => p.id === window.__duz.state().myId)
      return !!m?.inv?.[s - 1]
    },
    slot,
    { timeout: 10000 },
  )
}
const rightClick = async () => {
  await until(settled, 10000) // a previous zoom re-arms the secondary lock
  const g = me().guns[me().slot]
  g.nextFireTick = 0
  g.reloadDoneTick = 0
  await pg.evaluate(() => {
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
    return `scoped=${me.scoped}`
  })
const shot = async (name) => {
  console.log(name, await state())
  await pg.screenshot({ path: `${OUT}/${name}.png` })
}

await setGun(1, 'awp')
await key('Digit1')
await until(settled, 15000) // the 1.45 s deploy + 1.0 s scope lock, from the server's gun state
await waitSnapMe({ weapon: 'awp', scoped: 0 })
await shot('1-unscoped')
await rightClick()
await waitSnapMe({ scoped: 1 })
await shot('2-scoped-fov40')
await rightClick()
await waitSnapMe({ scoped: 2 })
await shot('3-scoped-fov10')
await rightClick()
await waitSnapMe({ scoped: 0 })
await shot('4-unscoped-again')

// Aspect-ratio sweep (PR #83 review): the overlay must stay a screen-height circle with a full
// black surround on 4:3 and 21:9. Scope back in and re-shoot at both viewports.
await rightClick()
await waitSnapMe({ scoped: 1 })
for (const [tag, vp] of [
  ['43', { width: 1024, height: 768 }],
  ['219', { width: 2560, height: 1080 }],
]) {
  await pg.setViewportSize(vp)
  await pg.waitForTimeout(400)
  await shot(`5-scoped-fov40-${tag}`)
}
clearInterval(god)
await b.close()
srv.stop()
console.log('DONE')
