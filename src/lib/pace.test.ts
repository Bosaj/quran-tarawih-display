import { describe, expect, it } from 'vitest'
import { Pace } from './pace.ts'

const after = (pace: Pace, ...times: number[]) => times.map((ms) => pace.add(ms)).at(-1)

describe('a computer too slow to follow the imam (#21)', () => {
  it('is told apart from one that keeps up', () => {
    expect(after(new Pace(), 1400, 1700, 1000, 1500, 1600)).toBe(false)
    expect(after(new Pace(), 4000, 5000)).toBe(true)
    expect(after(new Pace(), 3400, 3400, 3400)).toBe(true)
  })

  it('is noticed at the first window when it takes far too long', () => {
    expect(after(new Pace(), 17000)).toBe(true)
  })

  it('is not declared slow for one hiccup', () => {
    const pace = new Pace()
    expect(after(pace, 1500, 1500, 1500)).toBe(false)
    expect(after(pace, 12000)).toBe(false)
    expect(after(pace, 1500, 1500)).toBe(false)
  })

  it('is fast again once it keeps up, without going back and forth around the limit', () => {
    const pace = new Pace()
    after(pace, 5000, 5000, 5000)
    expect(after(pace, 2800, 2800, 2800, 2800, 2800)).toBe(true)
    expect(after(pace, 1500, 1500, 1500)).toBe(false)
    expect(after(pace, 2800, 2800, 2800, 2800, 2800)).toBe(false)
  })
})
