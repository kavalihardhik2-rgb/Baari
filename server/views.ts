/** Messages sent over the WebSocket. Shared by the server and the web app. */

/** Seconds. */
export type Wait = { low: number; high: number }

export type PublicView = {
  kind: 'public'
  slug: string
  name: string
  isOpen: boolean
  services: { id: number; name: string }[]
  waiting: number
  wait: Wait
}

export type TicketView = {
  kind: 'ticket'
  slug: string
  shopName: string
  number: number
  name: string
  nowServing: number[]
} & ({ status: 'waiting'; ahead: number; wait: Wait } | { status: 'serving' | 'done' | 'no_show' | 'left' })

export type DeskTicket = { id: number; number: number; name: string; service: string; since: string }

export type DeskView = {
  kind: 'desk'
  slug: string
  name: string
  isDemo: boolean
  isOpen: boolean
  staff: number
  services: { id: number; name: string; minutes: number }[]
  serving: DeskTicket[]
  waiting: (DeskTicket & { wait: Wait })[]
  /** Last 24 hours. `onTime` counts calls that landed within a minute of the range shown on joining. */
  stats: { served: number; avgWaitMinutes: number; predicted: number; onTime: number }
}

/** Close codes the web app acts on instead of reconnecting. */
export const NOT_FOUND = 4404
export const SIGNED_OUT = 4401
