import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildCorpus, type Corpus, type CorpusFile } from './corpus.ts'
import { RAHMAN } from './echo.fixture.ts'
import { Locator, TUNE } from './locator.ts'
import { similarity, words } from './normalize.ts'

let hafs: Corpus
beforeAll(() => {
  hafs = buildCorpus(JSON.parse(readFileSync('public/data/hafs.json', 'utf8')) as CorpusFile)
})
const surahAt = (pos: number) => hafs.ayahs[hafs.wordAyah[pos]!]![0]

describe('adding up the evidence of several windows', () => {
  it('gives exactly what the plain, slow computation gives', () => {
    // The last 1200 words of the Qur'an are enough to try every branch
    const from = hafs.words.length - 1200
    const n = 1200
    const often = new Map<string, number>()
    for (const w of hafs.words) often.set(w, (often.get(w) ?? 0) + 1)
    const gain = (heard: string, text: string) => {
      const sim = similarity(heard, text)
      if (sim <= TUNE.FLOOR) return -TUNE.MISS
      return ((sim - TUNE.FLOOR) / (1 - TUNE.FLOOR)) * Math.min(1, Math.max(0.2, Math.log2(hafs.words.length / often.get(text)!) / 12))
    }
    const locator = new Locator(hafs, from)
    let before: number[] = Array(n).fill(0)
    const start = hafs.ayahStart[hafs.surahStart[107]!]!
    for (let i = 0; i < 12; i++) {
      const heard = [...hafs.words.slice(start + i * 2, start + i * 2 + 5), i % 3 ? 'كلمه' : 'نس']
      let fit: number[] = Array(n).fill(0)
      for (const h of heard) {
        const row: number[] = []
        for (let j = 0; j < n; j++) row.push(Math.max(0, (j ? fit[j - 1]! : 0) + gain(h, hafs.words[from + j]!), fit[j]! - TUNE.SKIP_HEARD, (j ? row[j - 1]! : 0) - TUNE.SKIP_TEXT))
        fit = row
      }
      const total = fit.map((f, j) => {
        let old = 0
        for (let k = 0; k <= Math.min(n - 1, j + TUNE.BACK); k++) old = Math.max(old, before[k]! - TUNE.FAR * Math.max(0, j - k - TUNE.STRIDE))
        return Math.max(0, old * TUNE.KEEP + f - heard.length * TUNE.DUE)
      })
      before = total
      const place = locator.hear(heard)
      expect(place?.value ?? 0).toBeCloseTo(Math.max(...total), 3)
      if (place) expect(total[place.pos - from]).toBeCloseTo(place.value, 3)
    }
  })

  it('grows surer of the true place, window after window', () => {
    const locator = new Locator(hafs)
    const places = RAHMAN.map((w) => locator.hear(words(w)))
    const last = places.at(-1)!
    expect(surahAt(last.pos)).toBe(55)
    expect(last.value - last.stranger).toBeGreaterThan(4)
    expect(places[1]!.value - places[1]!.stranger).toBeLessThan(3) // one or two windows prove nothing
  })

  it('forgets when told to, and answers only from the part it was given', () => {
    const locator = new Locator(hafs, 0, 29)
    for (const w of RAHMAN) locator.hear(words(w))
    locator.reset()
    const place = locator.hear(words('إياك نعبد وإياك نستعين'))!
    expect(surahAt(place.pos)).toBe(1)
    expect(hafs.ayahs[hafs.wordAyah[place.pos]!]![1]).toBe(5)
    locator.reset()
    expect(locator.hear(words('قل أعوذ برب الفلق'))?.share ?? 0).toBeLessThan(0.5)
  })
})
