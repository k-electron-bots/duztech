import type { ClientMsg, ServerMsg } from '@duztech/protocol'
import { Room } from '@duztech/room'

export interface Transport {
  send(m: ClientMsg): void
  onmsg: (m: ServerMsg) => void
  close(): void
}

export function connectWs(): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws`)
    const t: Transport = {
      send: (m) => ws.readyState === 1 && ws.send(JSON.stringify(m)),
      onmsg: () => {},
      close: () => ws.close(),
    }
    ws.onmessage = (e) => t.onmsg(JSON.parse(e.data as string) as ServerMsg)
    ws.onopen = () => resolve(t)
    ws.onerror = () => reject(new Error('Cannot reach server'))
    ws.onclose = () => t.onmsg({ t: 'error', message: 'Disconnected' })
  })
}

/** Offline practice: the same authoritative Room runs inside the page. */
export function connectLocal(name: string): Transport {
  const room = new Room('LOCAL', (Date.now() & 0xffff) + 1)
  const t: Transport = {
    send: () => {},
    onmsg: () => {},
    close: () => clearInterval(timer),
  }
  const id = room.join(name, { send: (m) => t.onmsg(m) })
  if (id === null) throw new Error('room full')
  room.setBots(5)
  t.send = (m) => {
    if (m.t === 'input') room.pushInput(id, m.cmds)
    else if (m.t === 'team') {
      const message = room.teamRefusalMessage(id, m.team)
      if (!room.setTeam(id, m.team, true))
        t.onmsg({ t: 'error', message: message ?? 'That team is full (6 players)' })
    } else if (m.t === 'appearance') {
      if (!room.setAppearance(id, m.slot))
        t.onmsg({ t: 'error', message: 'Command not available.' })
    } else if (m.t === 'bots') {
      room.setBots({ T: m.T, CT: m.CT })
      if (m.difficulty !== undefined) room.setBotDifficulty(m.difficulty)
    } else if (m.t === 'ping') t.onmsg({ t: 'pong', c: m.c })
    else if (m.t === 'spong') room.pong(id, m.n)
  }
  const STEP = 1000 / 100
  let last = performance.now()
  let acc = 0
  const timer = setInterval(() => {
    const now = performance.now()
    acc = Math.min(acc + now - last, STEP * 6)
    last = now
    while (acc >= STEP) {
      acc -= STEP
      room.tick()
    }
  }, 4)
  setTimeout(() => t.onmsg({ t: 'welcome', id, code: 'LOCAL', host: true, tickRate: 100 }), 0)
  return t
}
