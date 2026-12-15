/**
 * Compares the predictor with the usual shortcut (people ahead x average minutes / staff) on simulated
 * days. The shortcut runs twice: with the minutes the owner typed, and with the true averages, which
 * no real shop would know.
 *
 * The shop in this simulation is deliberately unlike what its owner typed in, and its visit
 * lengths come from a gamma distribution, not the lognormal the predictor assumes.
 * These are synthetic numbers: they show the method works, not how any real shop will do.
 */
import { fitDuration, mulberry32, simulateWaits } from '../server/estimate.ts'

const DAYS = 60
const STAFF = 2
const services = [
  { typed: 10, real: 14 },
  { typed: 20, real: 17 },
  { typed: 45, real: 60 },
]
const random = mulberry32(42)

/** Gamma with shape 6 (sum of exponentials), so visits vary by about 40% around their mean. */
const visit = (meanMinutes: number) => {
  let sum = 0
  for (let i = 0; i < 6; i++) sum -= Math.log(1 - random())
  return (sum / 6) * meanMinutes * 60
}

type Person = { service: number; arrives: number; length: number; starts: number; ends: number }
const history: number[][] = services.map(() => [])
const errors = { typed: 0, real: 0, baari: 0 }
let inside = 0
let total = 0

for (let day = 0; day < DAYS; day++) {
  const people: Person[] = []
  const freeAt = new Array(STAFF).fill(0)
  for (let t = 0; t < 8 * 3600; t -= Math.log(1 - random()) * 14.5 * 60) {
    const pick = random()
    const service = pick < 0.5 ? 0 : pick < 0.85 ? 1 : 2
    const length = visit(services[service].real)
    const slot = freeAt.indexOf(Math.min(...freeAt))
    const starts = Math.max(t, freeAt[slot])
    freeAt[slot] = starts + length
    people.push({ service, arrives: t, length, starts, ends: starts + length })
  }

  for (const me of people) {
    const now = me.arrives
    const before = people.slice(0, people.indexOf(me))
    const serving = before.filter((p) => p.starts <= now && p.ends > now)
    const waiting = before.filter((p) => p.starts > now)
    if (serving.length < STAFF) continue // no wait to predict

    const done = before.filter((p) => p.ends <= now).sort((a, b) => b.ends - a.ends)
    const fits = services.map((s, i) =>
      fitDuration(s.typed, [...done.filter((p) => p.service === i).map((p) => p.length), ...history[i]].slice(0, 60)),
    )
    const range = simulateWaits(
      STAFF,
      serving.map((p) => ({ duration: fits[p.service], elapsed: now - p.starts })),
      waiting.map((p) => fits[p.service]),
    ).at(-1)!
    const ahead = [...serving, ...waiting]
    const shortcut = (minutes: 'typed' | 'real') =>
      ahead.reduce((sum, p) => sum + services[p.service][minutes] * 60, 0) / STAFF

    const actual = me.starts - now
    errors.typed += Math.abs(shortcut('typed') - actual)
    errors.real += Math.abs(shortcut('real') - actual)
    errors.baari += Math.abs((range.low + range.high) / 2 - actual)
    if (actual >= range.low && actual <= range.high) inside++
    total++
  }
  for (const p of [...people].sort((a, b) => a.ends - b.ends)) history[p.service].unshift(p.length)
}

const minutes = (seconds: number) => (seconds / total / 60).toFixed(1)
console.log(`${total} waits over ${DAYS} simulated days, ${STAFF} staff`)
console.log(`Average error, people ahead x typed minutes:  ${minutes(errors.typed)} min`)
console.log(`Average error, people ahead x true averages:  ${minutes(errors.real)} min`)
console.log(`Average error, Baari:                         ${minutes(errors.baari)} min`)
console.log(`Actual wait fell inside Baari's range:        ${Math.round((inside / total) * 100)}% (target 60%)`)
