/**
 * Tells whether this computer keeps up with the imam. The recogniser listens to 8 seconds at a time; when
 * each of them takes too long to understand, whole verses go by unheard, and the display skips them.
 */

/** Slow above this many milliseconds for one window, fast again below the second. Between them nothing changes. */
const SLOW = 3000
const FAST = 2500
/** How many of the last windows count. The middle one decides, so a single hiccup changes nothing. */
const LAST = 5
/** Time spent before the first verdict: three windows on a slow computer, one on a very slow one. */
const ENOUGH = 9000

export class Pace {
  private times: number[] = []
  slow = false

  /** Add the time taken by one window. Returns whether the computer is too slow. */
  add(ms: number): boolean {
    this.times = [...this.times, ms].slice(-LAST)
    const middle = [...this.times].sort((a, b) => a - b)[this.times.length >> 1]!
    if (this.slow) this.slow = middle > FAST
    else this.slow = middle > SLOW && this.times.reduce((a, b) => a + b, 0) >= ENOUGH
    return this.slow
  }
}
