/**
 * Wait-time prediction.
 *
 * 1. `fitDuration` learns how long a service takes. It starts from the minutes the owner typed in
 *    and moves towards what actually happens as visits are completed.
 * 2. `simulateWaits` plays the queue forward many times with random visit lengths and reports, for
 *    every person waiting, a low and a high estimate of when they will be called.
 *
 * Visit lengths are modelled as lognormal: never negative, and with a long right tail, which is
 * how appointments overrun in practice.
 */

/** Mean and standard deviation of ln(seconds). */
export type Duration = { mu: number; sigma: number }
export type Range = { low: number; high: number }

const PRIOR_SIGMA = 0.4
const PRIOR_WEIGHT = 4 // the owner's number counts as much as four real visits
const DECAY = 0.97 // each older visit counts 3% less than the one after it
const RUNS = 800
const LOW = 0.2
const HIGH = 0.8

/** `seconds` are past visit lengths, newest first. */
export function fitDuration(ownerMinutes: number, seconds: number[]): Duration {
  const priorMu = Math.log(ownerMinutes * 60) - PRIOR_SIGMA ** 2 / 2
  let weight = PRIOR_WEIGHT
  let sum = PRIOR_WEIGHT * priorMu
  seconds.forEach((s, i) => {
    const w = DECAY ** i
    weight += w
    sum += w * Math.log(s)
  })
  const mu = sum / weight

  let squares = PRIOR_WEIGHT * PRIOR_SIGMA ** 2
  seconds.forEach((s, i) => {
    squares += DECAY ** i * (Math.log(s) - mu) ** 2
  })
  return { mu, sigma: Math.sqrt(squares / weight) }
}

/**
 * Seconds until each waiting person is called, in queue order, plus one extra entry for somebody
 * who would join right now.
 */
export function simulateWaits(
  staff: number,
  serving: { duration: Duration; elapsed: number }[],
  waiting: Duration[],
): Range[] {
  const random = mulberry32(1) // fixed seed, so estimates do not jitter between updates
  const samples = Array.from({ length: waiting.length + 1 }, () => new Float64Array(RUNS))

  for (let run = 0; run < RUNS; run++) {
    const freeAt = serving.map((s) => remaining(s.duration, s.elapsed, random))
    while (freeAt.length < staff) freeAt.push(0)
    freeAt.sort((a, b) => a - b)
    // More people being served than staff: the first to finish do not open up a slot.
    freeAt.splice(0, freeAt.length - staff)

    for (let i = 0; i < samples.length; i++) {
      const next = freeAt.indexOf(Math.min(...freeAt))
      samples[i][run] = freeAt[next]
      if (i < waiting.length) freeAt[next] += sample(waiting[i], random)
    }
  }

  return samples.map((s) => {
    s.sort()
    return { low: s[Math.floor(RUNS * LOW)], high: s[Math.floor(RUNS * HIGH)] }
  })
}

/** Time left in a visit that has already lasted `elapsed`: redraw until the visit is longer than that. */
function remaining(d: Duration, elapsed: number, random: () => number): number {
  for (let i = 0; i < 30; i++) {
    const total = sample(d, random)
    if (total > elapsed) return total - elapsed
  }
  return elapsed * 0.1 // far past any normal visit: assume it is wrapping up
}

function sample(d: Duration, random: () => number): number {
  const gaussian = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  return Math.exp(d.mu + d.sigma * gaussian)
}

export function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
