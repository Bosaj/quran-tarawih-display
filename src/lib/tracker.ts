import type { Corpus } from './corpus.ts'
import { Locator, type Place } from './locator.ts'
import { similarity, words as toWords } from './normalize.ts'

/**
 * Follows a recitation through the text. It is fed the most recent words heard (a rolling window
 * from any speech recogniser) and answers with the position it believes the imam has reached.
 *
 * Rules, in order of importance:
 *  - Never jump on weak evidence. A wrong verse on a mosque screen is worse than a verse that stays
 *    a few seconds too long, so when unsure the tracker holds the last verse.
 *  - The further the move, the more words it takes. One word heard may be a mistake of the recogniser, and
 *    almost any word is found again somewhere in the next verses. A long move must be heard twice in a row.
 *  - Prefer continuity: the imam almost always goes on from where he was. Repeated phrases such as
 *    "فبأي آلاء ربكما تكذبان" resolve to the nearest occurrence ahead.
 *  - Each rak'ah opens with Al-Fatiha, then returns to where the recitation stopped.
 */

export type TrackerStatus = 'searching' | 'locked' | 'uncertain'

export interface TrackerState {
  status: TrackerStatus
  /** Index of the last word reached in corpus.words, or -1 before the first lock. */
  pos: number
  /** Index of the current ayah in corpus.ayahs, or -1. */
  ayah: number
  /** How well the latest words fit the text at `pos`, 0..1. */
  confidence: number
}

interface Fit {
  score: number
  end: number
  start: number
  matched: number
}

const WINDOW = 14
const WORD_MATCH = 0.7
/** Below this a word counts as a plain miss, however close it looks. */
const WORD_FLOOR = 0.5
const GAP_REFERENCE = 0.6 // the recogniser missed a word of the text
const GAP_HEARD = 0.75 // the recogniser produced a word that isn't in the text
/** How many words forward the display may go, by the number of words recognised (none, one, two...). */
const REACH = [0, 3, 12, 30, 70]
const AHEAD = REACH.at(-1)!
/** Up to here a move is a small step: two words are enough. Beyond it, a move must be heard twice. */
const CLOSE = REACH[2]!
const CLOSE_WORDS = 2
/** Words recognised before the display may go on to another surah. */
const SURAH_WORDS = 3
const BEHIND = 30
const FOLLOW_SCORE = 0.5
const FOLLOW_WORDS = 3
const JUMP_BACK_WORDS = 5
const FIND_SCORE = 0.66
const FIND_WORDS = 5
const MARGIN = 0.06
/** The same when the winner is not where the recitation was: a common phrase differs by one word from place to place. */
const MARGIN_FAR = 0.15
const NEAR_BONUS = 0.08
const NEAR_WORDS = 400
const LOST_AFTER = 3
const FATIHA_WORDS = 3
const FATIHA_SCORE = 0.7
/**
 * Proof needed by the search that adds up several windows (locator.ts). Measured so that it stays silent on
 * random words and on ordinary Arabic, yet finds a recitation through a strong echo.
 */
const PLACE_VALUE = 4
const PLACE_MARGIN = 3
/** The same against another verse of the same passage. A refrain leaves less, and the mistake would be small. */
const PLACE_MARGIN_NEAR = 0.5
const PLACE_SHARE = 0.3
const PLACE_SPAN = 4
const PLACE_NOW = 1
/** The same to go on within Al-Fatiha: 25 words, recited in order. */
const OPENING_SHARE = 0.35
const OPENING_NOW = 0.8
/** And to recognise that it has begun: it must also explain what was heard better than any other place. */
const BEGIN_VALUE = 3.5
const BEGIN_MARGIN = 2
const BEGIN_SHARE = 0.28

/** Words said aloud in prayer that are not part of the running recitation. */
const FILLERS = [
  'الله اكبر',
  'سمع الله لمن حمده',
  'ربنا ولك الحمد',
  'ربنا لك الحمد',
  'اعوذ بالله من الشيطان الرجيم',
  'بسم الله الرحمن الرحيم',
  'صدق الله العظيم',
  'السلام عليكم ورحمه الله',
  'امين',
].map(toWords)

export function dropFillers(heard: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < heard.length; i++) {
    const hit = FILLERS.find((f) => f.every((w, k) => heard[i + k] === w))
    if (hit) {
      i += hit.length - 1
      continue
    }
    out.push(heard[i]!)
  }
  return out
}

/**
 * Best placement of the heard words inside corpus.words[from, to): free to start and end anywhere,
 * tolerant of missed words, extra words, and one word heard as two (يا أيها / يأيها).
 * `prefer` nudges ties toward the position nearest it.
 */
export function fitWindow(corpus: Corpus, heard: string[], from: number, to: number, prefer?: number): Fit {
  const ref = corpus.words
  const lo = Math.max(0, from)
  const hi = Math.min(ref.length, to)
  const n = hi - lo
  const m = heard.length
  const none: Fit = { score: 0, end: -1, start: -1, matched: 0 }
  if (n <= 0 || m === 0) return none
  const width = n + 1
  const cost = new Float32Array((m + 1) * width)
  const start = new Int32Array((m + 1) * width)
  const hits = new Int16Array((m + 1) * width)
  for (let j = 0; j <= n; j++) start[j] = lo + j
  for (let i = 1; i <= m; i++) {
    const row = i * width
    const up = row - width
    const word = heard[i - 1]!
    cost[row] = cost[up]! + GAP_HEARD
    start[row] = lo
    for (let j = 1; j <= n; j++) {
      const target = ref[lo + j - 1]!
      const sim = similarity(word, target)
      let best = cost[up + j - 1]! + (sim < WORD_FLOOR ? 1 : 1 - sim)
      let prev = up + j - 1
      let got = sim >= WORD_MATCH ? 1 : 0
      const skipText = cost[row + j - 1]! + GAP_REFERENCE
      if (skipText < best) {
        best = skipText
        prev = row + j - 1
        got = 0
      }
      const skipHeard = cost[up + j]! + GAP_HEARD
      if (skipHeard < best) {
        best = skipHeard
        prev = up + j
        got = 0
      }
      if (i >= 2) {
        const joined = similarity(heard[i - 2]! + word, target)
        const merged = cost[up - width + j - 1]! + (joined < WORD_FLOOR ? 2 : 1 - joined)
        if (joined >= WORD_MATCH && merged < best) {
          best = merged
          prev = up - width + j - 1
          got = 1
        }
      }
      cost[row + j] = best
      start[row + j] = start[prev]!
      hits[row + j] = hits[prev]! + got
    }
  }
  const last = m * width
  let bestJ = -1
  let bestValue = Infinity
  for (let j = 1; j <= n; j++) {
    const nudge = prefer === undefined ? 0 : Math.abs(lo + j - 1 - prefer) * 0.002
    const value = cost[last + j]! + nudge
    if (value < bestValue) {
      bestValue = value
      bestJ = j
    }
  }
  if (bestJ < 0) return none
  return { score: Math.max(0, 1 - cost[last + bestJ]! / m), end: lo + bestJ - 1, start: start[last + bestJ]!, matched: hits[last + bestJ]! }
}

export class AyahTracker {
  private pos = -1
  /** Where the running recitation stands, kept while the imam recites Al-Fatiha. */
  private anchor = -1
  private misses = 0
  /** Where the last words pointed, when that was too far to believe at once; -1 otherwise. */
  private pending = -1
  /** The place that the search over several windows named last, or -1. It must name it twice in a row. */
  private claim = -1
  private readonly locator: Locator
  /** The same search kept to Al-Fatiha: 25 words, so little proof is needed, and it is certain to come. */
  private readonly opening: Locator
  private openingClaim = -1
  private confidence = 0
  private status: TrackerStatus = 'searching'
  private lastKey = ''
  private readonly fatihaEnd: number
  private readonly corpus: Corpus

  constructor(corpus: Corpus) {
    this.corpus = corpus
    this.fatihaEnd = (corpus.ayahStart[corpus.surahStart[2] ?? 0] ?? 0) - 1
    this.locator = new Locator(corpus, this.fatihaEnd + 1)
    this.opening = new Locator(corpus, 0, this.fatihaEnd + 1)
  }

  get state(): TrackerState {
    return { status: this.status, pos: this.pos, ayah: this.pos < 0 ? -1 : (this.corpus.wordAyah[this.pos] ?? -1), confidence: this.confidence }
  }

  /** Show an ayah now: the technician's manual correction. */
  jumpTo(ayahIndex: number) {
    this.pos = this.corpus.ayahStart[ayahIndex] ?? 0
    if (this.pos > this.fatihaEnd) this.anchor = this.pos
    this.status = 'locked'
    this.confidence = 1
    this.misses = 0
    this.pending = -1
    this.forget()
    this.lastKey = ''
  }

  /** Remember where the recitation should resume, without showing anything until it is heard. */
  expectAt(ayahIndex: number) {
    this.reset()
    this.anchor = this.corpus.ayahStart[ayahIndex] ?? -1
  }

  reset() {
    this.pos = -1
    this.anchor = -1
    this.status = 'searching'
    this.confidence = 0
    this.misses = 0
    this.pending = -1
    this.forget()
    this.lastKey = ''
  }

  /** Give the latest words heard, as raw recogniser text. Safe to call on every partial result. */
  hear(text: string): TrackerState {
    const heard = dropFillers(toWords(text)).slice(-WINDOW)
    const key = heard.join(' ')
    if (key === this.lastKey || heard.length === 0) return this.state
    this.lastKey = key
    const inOpening = this.inFatiha(this.pos) ? this.opening.hear(heard) : undefined
    if (this.pos >= 0 && this.follow(heard)) return this.state
    if (inOpening && this.goOnInFatiha(inOpening)) return this.state
    if (this.pos < 0 && this.anchor >= 0) {
      const fit = fitWindow(this.corpus, heard, this.anchor - 4, this.anchor + AHEAD, this.anchor)
      if (fit.score >= FOLLOW_SCORE && fit.matched >= FOLLOW_WORDS + 1) {
        this.moveTo(fit)
        return this.state
      }
    }
    if (this.findFatiha(heard)) return this.state
    const place = this.locator.hear(heard)
    if (heard.length >= FIND_WORDS && this.find(heard)) return this.state
    this.addUp(place, inOpening === undefined ? this.opening.hear(heard) : null)
    return this.state
  }

  private inFatiha(pos: number) {
    return pos >= 0 && pos <= this.fatihaEnd
  }

  /**
   * Best placement around `here`, no further ahead than the words recognised allow. When a placement is
   * too far for its evidence, look again closer: the imam may well be there.
   */
  private fitNear(heard: string[], here: number): Fit {
    let last = Infinity
    for (;;) {
      const fit = fitWindow(this.corpus, heard, here - BEHIND, Math.min(last, here + AHEAD) + 1, here)
      const limit = this.furthest(here, fit.matched)
      if (fit.end <= limit) return fit
      last = limit
    }
  }

  /** The last word the display may reach from `here` when `matched` words were recognised. */
  private furthest(here: number, matched: number): number {
    const { ayahs, ayahStart, surahStart, wordAyah, words } = this.corpus
    const limit = here + (REACH[matched] ?? AHEAD)
    if (matched >= SURAH_WORDS) return limit
    const next = surahStart[(ayahs[wordAyah[here]!]?.[0] ?? 114) + 1]
    return Math.min(limit, (next === undefined ? words.length : ayahStart[next]!) - 1)
  }

  /** Try to continue locally. Returns true when the words fit near the current position. */
  private follow(heard: string[]): boolean {
    const here = this.pos
    let from = here
    let fit = this.fitNear(heard, here)
    // Near the end of Al-Fatiha the imam is about to return to where he stopped.
    if (this.inFatiha(here) && this.anchor >= 0) {
      const back = fitWindow(this.corpus, heard, this.anchor - 4, this.anchor + AHEAD, this.anchor)
      if (back.matched >= FOLLOW_WORDS && back.score > fit.score) {
        fit = back
        from = this.anchor
      }
    }
    const ahead = fit.end - from
    const needed = Math.min(ahead >= 0 && ahead <= CLOSE ? CLOSE_WORDS : FOLLOW_WORDS, heard.length)
    if (fit.score >= FOLLOW_SCORE && fit.matched >= needed) {
      // Going back means the imam repeated a passage: only believe it on stronger evidence.
      if (fit.end < here && !this.inFatiha(fit.end) && fit.matched < JUMP_BACK_WORDS) {
        this.pending = -1
        this.confidence = fit.score
        return true
      }
      // A long step forward: hold until the next words point there too.
      if (ahead > CLOSE && (this.pending < 0 || Math.abs(this.pending - fit.end) > CLOSE)) {
        this.pending = fit.end
        this.confidence = fit.score
        return true
      }
      this.moveTo(fit)
      return true
    }
    this.pending = -1
    this.misses++
    this.confidence = fit.score
    if (this.misses >= LOST_AFTER) this.status = 'uncertain'
    return false
  }

  /** In Al-Fatiha, words too garbled to follow one window at a time still add up. Only ever forward. */
  private goOnInFatiha(place: Place): boolean {
    const sure = place.pos > this.pos && place.pos - this.pos <= CLOSE && place.share >= OPENING_SHARE && place.now >= OPENING_NOW
    const again = sure && this.openingClaim > this.pos && Math.abs(place.pos - this.openingClaim) <= CLOSE
    this.openingClaim = sure ? place.pos : -1
    if (again) this.settle(place)
    return again
  }

  /**
   * Al-Fatiha opens every rak'ah and is recited slowly, so a few seconds may hold only three or four of
   * its words: too few for a whole-text search, but enough given how certain it is to come.
   */
  private findFatiha(heard: string[]): boolean {
    if (this.inFatiha(this.pos)) return false
    const fit = fitWindow(this.corpus, heard, 0, this.fatihaEnd + 1)
    if (fit.matched < FATIHA_WORDS || fit.score < FATIHA_SCORE) return false
    this.moveTo(fit)
    return true
  }

  /**
   * When one window is not enough, look at what several say together: only the true place goes on fitting. It
   * must be named twice in a row; a window that says little in between changes nothing.
   */
  private addUp(text: Place | null, opening: Place | null) {
    const begins =
      opening && opening.value >= BEGIN_VALUE && opening.value - (text?.value ?? 0) >= BEGIN_MARGIN && opening.share >= BEGIN_SHARE && opening.span >= PLACE_SPAN && opening.now >= PLACE_NOW
    if (begins && this.openingClaim >= 0) return this.settle(opening)
    this.openingClaim = begins ? opening.pos : -1
    if (!text) return
    const known = this.claim >= 0 && Math.abs(text.pos - this.claim) <= CLOSE
    const sure =
      text.value >= PLACE_VALUE && text.value - text.stranger >= PLACE_MARGIN && text.value - text.rival >= PLACE_MARGIN_NEAR && text.share >= PLACE_SHARE && text.span >= PLACE_SPAN && text.now >= PLACE_NOW
    if (sure && known) return this.settle(text)
    if (sure || !known) this.claim = sure ? text.pos : -1
  }

  private settle(place: Place) {
    this.moveTo({ start: place.pos, end: place.pos, score: place.share, matched: 0 })
  }

  private forget() {
    this.claim = -1
    this.openingClaim = -1
    this.locator.reset()
    this.opening.reset()
  }

  /** Search the whole text. Only moves on a clear winner. */
  private find(heard: string[]): boolean {
    const { pairs } = this.corpus
    const seeds = new Set<number>()
    for (let i = 0; i + 1 < heard.length; i++) {
      for (const p of pairs.get(`${heard[i]} ${heard[i + 1]}`) ?? []) seeds.add(Math.floor((p - i) / 8) * 8)
    }
    if (seeds.size === 0) return false
    const near = this.anchor >= 0 ? this.anchor : this.pos
    const fits: (Fit & { value: number })[] = []
    for (const seed of seeds) {
      const fit = fitWindow(this.corpus, heard, seed - 6, seed + heard.length + 14)
      if (fit.end < 0) continue
      const ahead = near < 0 ? -1 : fit.end - near
      const bonus = near >= 0 && ahead >= -BEHIND && ahead <= NEAR_WORDS ? NEAR_BONUS : 0
      fits.push({ ...fit, value: fit.score + bonus })
    }
    fits.sort((a, b) => b.value - a.value)
    const best = fits[0]
    if (!best || best.score < FIND_SCORE || best.matched < FIND_WORDS) return false
    const rival = fits.find((f) => Math.abs(f.end - best.end) > 30)
    if (rival && best.value - rival.value < (best.value > best.score ? MARGIN : MARGIN_FAR)) return false // the same words occur elsewhere: wait for more
    // Only verses that share two words in a row were compared. A nearly identical one may have been left out.
    if (best.value === best.score && this.locator.fitsBetterElsewhere(best.end)) return false
    this.moveTo(best)
    return true
  }

  private moveTo(fit: Fit) {
    this.pos = fit.end
    if (!this.inFatiha(fit.end)) {
      this.anchor = fit.end
      this.forget()
    }
    this.status = 'locked'
    this.confidence = fit.score
    this.misses = 0
    this.pending = -1
  }
}
