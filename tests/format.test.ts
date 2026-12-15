import { expect, it } from 'vitest'
import { formatWait } from '../web/src/format.ts'

it.each([
  [0, 0, 'Any minute now'],
  [0, 5, 'Under 5 min'],
  [8, 13, '8–13 min'],
  [22, 41, '20–45 min'],
  [100, 170, '1–3 hours'],
  [30, 130, 'Under 3 hours'],
])('formats %i to %i minutes as "%s"', (low, high, text) => {
  expect(formatWait({ low: low * 60, high: high * 60 })).toBe(text)
})
