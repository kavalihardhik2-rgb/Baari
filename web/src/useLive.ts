import { useEffect, useState } from 'react'
import { NOT_FOUND, SIGNED_OUT } from '../../server/views.ts'

type Link = 'connecting' | 'live' | 'lost' | 'missing' | 'signed-out'

/** The server sends something at least every 20 seconds, so this much silence means the link is dead. */
const SILENCE_MS = 45_000

/** Keeps the latest view from the server, reconnecting whenever the connection drops. */
export function useLive<T>(path: string): { view: T | null; link: Link } {
  const [view, setView] = useState<T | null>(null)
  const [link, setLink] = useState<Link>('connecting')

  useEffect(() => {
    let socket: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let silence: ReturnType<typeof setTimeout>
    let tries = 0
    let stopped = false

    const open = () => {
      clearTimeout(retry)
      const mine = (socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`))
      const drop = (code?: number) => {
        if (stopped || mine !== socket) return
        clearTimeout(silence)
        if (code === NOT_FOUND || code === SIGNED_OUT) {
          stopped = true
          setLink(code === NOT_FOUND ? 'missing' : 'signed-out')
          return
        }
        setLink('lost')
        // 1s, 2s, 4s ... 15s, spread out so phones do not all return at once after a restart.
        retry = setTimeout(open, Math.min(15_000, 1000 * 2 ** tries++) * (0.5 + Math.random() / 2))
      }
      const listen = () => {
        clearTimeout(silence)
        silence = setTimeout(() => {
          mine.close()
          drop()
        }, SILENCE_MS)
      }
      mine.onopen = listen
      mine.onclose = (event) => drop(event.code)
      mine.onmessage = (event) => {
        if (stopped || mine !== socket) return
        tries = 0
        listen()
        setView(JSON.parse(event.data))
        setLink('live')
      }
    }

    // Phones cut connections while the screen is off. Come back the moment it is on again.
    const wake = () => {
      if (!stopped && document.visibilityState === 'visible' && socket.readyState > WebSocket.OPEN) open()
    }

    open()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    return () => {
      stopped = true
      clearTimeout(retry)
      clearTimeout(silence)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      socket.close()
    }
  }, [path])

  return { view, link }
}
