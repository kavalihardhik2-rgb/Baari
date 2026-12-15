import { describe, expect, it } from 'vitest'
import { fitDuration, simulateWaits } from '../server/estimate.ts'

const mean = (d: { mu: number; sigma: number }) => Math.exp(d.mu + d.sigma ** 2 / 2) / 60

describe('fitDuration', () => {
  it('uses the owner’s minutes when there is no history', () => {
    expect(mean(fitDuration(20, []))).toBeCloseTo(20)
  })

  it('moves to what really happens as visits complete', () => {
    const afterThree = mean(fitDuration(10, new Array(3).fill(30 * 60)))
    const afterFifty = mean(fitDuration(10, new Array(50).fill(30 * 60)))
    expect(afterThree).toBeGreaterThan(10)
    expect(afterThree).toBeLessThan(afterFifty)
    expect(afterFifty).toBeGreaterThan(25)
  })

  it('trusts recent visits more than old ones', () => {
    const slow = new Array(30).fill(40 * 60)
    const fast = new Array(30).fill(10 * 60)
    expect(mean(fitDuration(20, [...slow, ...fast]))).toBeGreaterThan(mean(fitDuration(20, [...fast, ...slow])))
  })
})

describe('simulateWaits', () => {
  const twenty = fitDuration(20, [])

  it('says no wait when a staff member is free and nobody is ahead', () => {
    expect(simulateWaits(2, [{ duration: twenty, elapsed: 0 }], [])).toEqual([{ low: 0, high: 0 }])
  })

  it('gives later people longer waits, and one extra entry for the next to join', () => {
    const waits = simulateWaits(1, [{ duration: twenty, elapsed: 0 }], [twenty, twenty])
    expect(waits).toHaveLength(3)
    expect(waits[1].low).toBeGreaterThan(waits[0].low)
    expect(waits[2].high).toBeGreaterThan(waits[1].high)
  })

  it('is shorter with more staff, and when the current visit is further along', () => {
    const wait = (staff: number, elapsed: number) =>
      simulateWaits(staff, new Array(staff).fill({ duration: twenty, elapsed }), [twenty, twenty, twenty]).at(-1)!
    expect(wait(3, 0).high).toBeLessThan(wait(1, 0).high)
    expect(wait(1, 900).high).toBeLessThan(wait(1, 0).high)
  })

  it('keeps working when a visit runs far over', () => {
    const [wait] = simulateWaits(1, [{ duration: twenty, elapsed: 5 * 3600 }], [])
    expect(wait.low).toBeGreaterThan(0)
    expect(Number.isFinite(wait.high)).toBe(true)
  })

  it('does not count a slot as free while more people are being served than there are staff', () => {
    const serving = [0, 600, 1100].map((elapsed) => ({ duration: twenty, elapsed }))
    expect(simulateWaits(1, serving, [])[0].low).toBeGreaterThan(simulateWaits(3, serving, [])[0].low)
  })
})
