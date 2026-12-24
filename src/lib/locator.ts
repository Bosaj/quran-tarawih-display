import type { Corpus } from './corpus.ts'
import { similarity } from './normalize.ts'

/**
 * Finds where the imam is in the whole text when nobody told the display, by adding up the evidence of
 * several windows in a row. Through the echo of a hall a window may leave three words out of six, and those
 * three are found in many places. But only one place also has the words that come next, and the next.
 *
 * For every word of the Qur'an it keeps how well a recitation that has just reached that word explains
 * everything heard lately. A window adds to the places it fits, and a place only inherits from places a few
 * words behind it, so a false one stops growing while the true one goes on.
 */

export interface Place {
  pos: number
  /** Evidence for this place, for the best one some words away, and for the best one in another passage. */
  value: number
  rival: number
  stranger: number
  /** Words of the text covered since this path began. */
  span: number
  /** What the last window alone says of this place. */
  now: number
  /** How much of what was heard since this path began it explains, 0..1. */
  share: number
}

/** Chosen on recitations with and without an echo; words of random or ordinary Arabic must stay below the proof. */
export const TUNE = {
  /** Two words closer than this belong to one place, and beyond the second number to another passage. */
  APART: 10,
  ELSEWHERE: 60,
  /** One window: how alike two words must be to count, and what a miss, a word left out or a word added costs. */
  FLOOR: 0.5,
  MISS: 0.25,
  SKIP_TEXT: 0.3,
  SKIP_HEARD: 0.15,
  /** Only the last words of a window are used. */
  HEARD: 10,
  /** From one window to the next: how much is remembered, how many words the imam may have moved, and the price of each one further. */
  KEEP: 0.93,
  BACK: 2,
  STRIDE: 5,
  FAR: 0.2,
  /** What a place must explain of each word heard to keep its evidence. */
  DUE: 0.15,
}

interface Index {
  vocab: string[]
  /** For each word of the text, its entry in `vocab`. */
  ids: Int32Array
  /** A rare word says more about the place than "from" or "Allah". */
  weight: Float32Array
  /** Which letters each word has, and how many of them come back: enough to rule out most words at once. */
  letters: Int32Array
  repeats: Uint8Array
  gains: Map<string, Float32Array>
}

const indexes = new WeakMap<Corpus, Index>()

const lettersOf = (word: string) => {
  let set = 0
  for (let i = 0; i < word.length; i++) set |= 1 << (word.charCodeAt(i) & 31)
  return set
}
const countBits = (set: number) => {
  let n = 0
  for (let rest = set; rest; rest &= rest - 1) n++
  return n
}

function indexOf(corpus: Corpus): Index {
  const known = indexes.get(corpus)
  if (known) return known
  const at = new Map<string, number>()
  const vocab: string[] = []
  const counts: number[] = []
  const ids = Int32Array.from(corpus.words, (w) => {
    let id = at.get(w)
    if (id === undefined) {
      id = vocab.push(w) - 1
      at.set(w, id)
      counts.push(0)
    }
    counts[id]!++
    return id
  })
  const weight = Float32Array.from(counts, (n) => Math.min(1, Math.max(0.2, Math.log2(corpus.words.length / n) / 12)))
  const letters = Int32Array.from(vocab, lettersOf)
  const repeats = Uint8Array.from(vocab, (v, id) => v.length - countBits(letters[id]!))
  const index: Index = { vocab, ids, weight, letters, repeats, gains: new Map() }
  indexes.set(corpus, index)
  return index
}

/** What hearing `word` is worth for each different word of the text. */
function gainsOf(index: Index, word: string): Float32Array {
  const known = index.gains.get(word)
  if (known) return known
  const { vocab, weight, letters, repeats } = index
  const own = lettersOf(word)
  const ownRepeats = word.length - countBits(own)
  const out = new Float32Array(vocab.length).fill(-TUNE.MISS)
  for (let id = 0; id < vocab.length; id++) {
    const v = vocab[id]!
    // Letters the two can share at most
    const shared = countBits(own & letters[id]!) + Math.min(ownRepeats, repeats[id]!)
    if (shared <= Math.max(v.length, word.length) * TUNE.FLOOR) continue
    const sim = similarity(word, v)
    if (sim > TUNE.FLOOR) out[id] = ((sim - TUNE.FLOOR) / (1 - TUNE.FLOOR)) * weight[id]!
  }
  if (index.gains.size > 400) index.gains.clear()
  index.gains.set(word, out)
  return out
}

/** What is known of each word of the text after a window. */
interface Paths {
  /** The evidence that the imam is there. */
  total: Float32Array
  /** Where that path began. */
  begin: Int32Array
  /** How many words were heard since. */
  spoken: Float32Array
}
const noPaths = (n: number): Paths => ({ total: new Float32Array(n), begin: new Int32Array(n), spoken: new Float32Array(n) })

export class Locator {
  private readonly corpus: Corpus
  /** The words of the text it may answer with: from the first, up to but not including the second. */
  private readonly from: number
  private readonly to: number
  /** Working tables, made at the first window (most of the time nobody needs them) and then used again. */
  private tables: { now: Paths; next: Paths; fit: Float32Array; line: Float32Array } | null = null
  private empty = true

  constructor(corpus: Corpus, from = 0, to = corpus.words.length) {
    this.corpus = corpus
    this.from = from
    this.to = to
  }

  reset() {
    if (this.empty) return
    this.empty = true
    this.tables?.now.total.fill(0)
  }

  /** Whether another passage explains the last window better than the place around `pos` does. */
  fitsBetterElsewhere(pos: number): boolean {
    const fit = this.tables?.fit
    const at = pos - this.from
    if (this.empty || !fit || at < 0 || at >= fit.length) return false
    let here = 0
    let elsewhere = 0
    for (let j = 0; j < fit.length; j++) {
      const apart = Math.abs(j - at)
      if (apart <= TUNE.APART) here = Math.max(here, fit[j]!)
      else if (apart > TUNE.ELSEWHERE) elsewhere = Math.max(elsewhere, fit[j]!)
    }
    return elsewhere > here
  }

  /** How well the heard words fit when the last one falls on each word of the text. Free to start anywhere. */
  private align(heard: string[], above: Float32Array, row: Float32Array): [Float32Array, Float32Array] {
    const index = indexOf(this.corpus)
    const { ids } = index
    const { from } = this
    const n = above.length
    above.fill(0)
    for (const word of heard) {
      const gains = gainsOf(index, word)
      let left = 0
      let diagonal = 0
      for (let j = 0; j < n; j++) {
        const up = above[j]!
        let best = diagonal + gains[ids[from + j]!]!
        if (up - TUNE.SKIP_HEARD > best) best = up - TUNE.SKIP_HEARD
        if (left - TUNE.SKIP_TEXT > best) best = left - TUNE.SKIP_TEXT
        if (best < 0) best = 0
        left = best
        row[j] = best
        diagonal = up
      }
      ;[above, row] = [row, above]
    }
    return [above, row]
  }

  /** Add one window of heard words. */
  hear(words: string[]): Place | null {
    const n = this.to - this.from
    const heard = words.slice(-TUNE.HEARD)
    const tables = (this.tables ??= { now: noPaths(n), next: noPaths(n), fit: new Float32Array(n), line: new Float32Array(n) })
    const [fit, line] = this.align(heard, tables.fit, tables.line)
    const before = tables.now
    const after = tables.next
    this.tables = { now: after, next: before, fit, line }
    this.empty = false
    // Any path must explain a small part of each window. One that does not fades, and a fresh one takes its place.
    const due = heard.length * TUNE.DUE
    let pos = -1
    let value = 0
    // Where the imam was one window ago: a few words behind, or just ahead as the end of a window is often
    // misheard. Further behind is possible too (a slow computer, a verse lost in the echo), at a price per word.
    let near = 0
    for (let k = 0; k < Math.min(n, TUNE.BACK); k++) if (before.total[k]! > before.total[near]!) near = k
    let far = 0
    let farValue = 0
    for (let j = 0; j < n; j++) {
      const reach = Math.min(n - 1, j + TUNE.BACK)
      if (before.total[reach]! >= before.total[near]!) near = reach
      else if (near < j - TUNE.STRIDE) {
        near = j - TUNE.STRIDE
        for (let k = near + 1; k <= reach; k++) if (before.total[k]! >= before.total[near]!) near = k
      }
      farValue -= TUNE.FAR
      const leaving = j - TUNE.STRIDE - 1
      if (leaving >= 0 && before.total[leaving]! - TUNE.FAR > farValue) {
        far = leaving
        farValue = before.total[leaving]! - TUNE.FAR
      }
      const distant = farValue > before.total[near]!
      const source = distant ? far : near
      const carried = (distant ? farValue : before.total[near]!) * TUNE.KEEP
      const sum = Math.max(0, carried + fit[j]! - due)
      after.total[j] = sum
      if (carried > 0 && sum > 0) {
        after.begin[j] = before.begin[source]!
        after.spoken[j] = before.spoken[source]! * TUNE.KEEP + heard.length
      } else {
        after.begin[j] = j
        after.spoken[j] = sum > 0 ? heard.length : 0
      }
      if (sum > value) {
        value = sum
        pos = j
      }
    }
    if (pos < 0) return null
    let rival = 0
    let stranger = 0
    for (let j = 0; j < n; j++) {
      const apart = Math.abs(j - pos)
      if (apart > TUNE.APART && after.total[j]! > rival) rival = after.total[j]!
      if (apart > TUNE.ELSEWHERE && after.total[j]! > stranger) stranger = after.total[j]!
    }
    return { pos: this.from + pos, value, rival, stranger, span: pos - after.begin[pos]!, now: fit[pos]!, share: value / after.spoken[pos]! + TUNE.DUE }
  }
}
