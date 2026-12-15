import type { WebSocket } from 'ws'
import type { Db } from './db.ts'
import { closedTicketView, deskView, loadState, publicView, ticketView, type ShopState } from './queue.ts'
import { NOT_FOUND } from './views.ts'

export type Viewer = { kind: 'public' } | { kind: 'desk' } | { kind: 'ticket'; token: string }

const TICK_MS = 20_000

/**
 * Keeps every open screen in step with the database. Each shop is a room. After a change, the
 * shop's state is loaded once and every screen in the room is sent its own view of it.
 */
export function createLive(db: Db, onError: (err: unknown) => void) {
  const rooms = new Map<number, Map<WebSocket, Viewer>>()
  const alive = new WeakSet<WebSocket>()
  const running = new Map<number, { again: boolean }>()

  async function send(socket: WebSocket, viewer: Viewer, state: ShopState) {
    const view =
      viewer.kind === 'public'
        ? publicView(state)
        : viewer.kind === 'desk'
          ? await deskView(db, state)
          : (ticketView(state, viewer.token) ?? (await closedTicketView(db, viewer.token)))
    if (view && socket.readyState === socket.OPEN) socket.send(JSON.stringify(view))
  }

  /** Runs one at a time per shop, so an older state can never be sent after a newer one. */
  async function refresh(shopId: number): Promise<void> {
    const current = running.get(shopId)
    if (current) {
      current.again = true
      return
    }
    const run = { again: true }
    running.set(shopId, run)
    try {
      while (run.again) {
        run.again = false
        const room = rooms.get(shopId)
        if (!room) break
        const state = await loadState(db, shopId)
        for (const [socket, viewer] of [...room]) {
          if (state) await send(socket, viewer, state)
          else socket.close(NOT_FOUND)
        }
      }
    } catch (err) {
      onError(err)
    } finally {
      running.delete(shopId)
    }
  }

  function add(shopId: number, socket: WebSocket, viewer: Viewer) {
    if (socket.readyState !== socket.OPEN) return
    const room = rooms.get(shopId) ?? new Map<WebSocket, Viewer>()
    rooms.set(shopId, room.set(socket, viewer))
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    socket.on('close', () => {
      room.delete(socket)
      if (room.size === 0 && rooms.get(shopId) === room) rooms.delete(shopId)
    })
    void refresh(shopId)
  }

  // Waits shrink as time passes even when nobody touches the queue. Also drops dead connections.
  const tick = setInterval(() => {
    for (const [shopId, room] of rooms) {
      for (const socket of room.keys()) {
        if (!alive.has(socket)) socket.terminate()
        else {
          alive.delete(socket)
          socket.ping()
        }
      }
      void refresh(shopId)
    }
  }, TICK_MS)

  return { add, refresh, stop: () => clearInterval(tick) }
}
