import type { Wait } from '../../server/views.ts'

/** "Any minute now", "Under 5 min", "10–20 min" or "2–3 hours". */
export function formatWait({ low, high }: Wait): string {
  const step = high > 30 * 60 ? 5 : 1
  const from = Math.floor(low / 60 / step) * step
  const to = Math.ceil(high / 60 / step) * step
  if (to <= 2) return 'Any minute now'
  if (from === 0) return `Under ${to} min`
  if (to > 120) {
    const [a, b] = [Math.floor(from / 60), Math.ceil(to / 60)]
    return a === 0 ? `Under ${b} hours` : `${a}–${b} hours`
  }
  return from === to ? `About ${to} min` : `${from}–${to} min`
}

export const people = (n: number) => (n === 1 ? '1 person' : `${n} people`)

/** Remembers this phone's ticket for a shop. Storage can be blocked, in which case scanning again starts over. */
export const savedTicket = {
  get: (slug: string) => {
    try {
      return localStorage.getItem(`baari:${slug}`)
    } catch {
      return null
    }
  },
  set: (slug: string, token: string) => {
    try {
      localStorage.setItem(`baari:${slug}`, token)
    } catch {}
  },
  clear: (slug: string) => {
    try {
      localStorage.removeItem(`baari:${slug}`)
    } catch {}
  },
}
