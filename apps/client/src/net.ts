import type { ClientMsg, ServerMsg } from '@duztech/protocol'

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
