/**
 * Spelling-tolerant word forms used only for matching what was heard against the text.
 * The Uthmani text shown on screen is never altered; this skeleton is thrown away after comparing.
 *
 * Uthmani script and everyday spelling differ mostly in alifs and hamza seats (ٱلْعَٰلَمِينَ / العالمين,
 * يُومِنُونَ / يؤمنون), so the skeleton drops every mark and alif and folds the seats.
 */

const STRIP = /[\p{M}\p{Lm}\p{Cf}ـءاٱ]/gu
const NOT_ARABIC = /[^ء-يٮ-ۓ]/gu

export function skeleton(word: string): string {
  return word
    .normalize('NFD') // أ إ آ ؤ ئ become a base letter + mark
    .replace(STRIP, '')
    .replace(/[ىی]/g, 'ي') // ى ی → ي
    .replace(/ة/g, 'ه') // ة → ه
    .replace(/ک/g, 'ك') // ک → ك
    .replace(NOT_ARABIC, '')
}

/** Split any Arabic text into skeleton words, dropping verse numbers, signs and empties. */
export function words(text: string): string[] {
  return text
    .split(/[\s ]+/u)
    .map(skeleton)
    .filter(Boolean)
}

/** One line of the distance table, reused: a search of the whole text compares thousands of words. */
let line = new Uint16Array(32)

function editDistance(a: string, b: string): number {
  if (a === b) return 0
  if (line.length <= b.length) line = new Uint16Array(b.length * 2)
  for (let j = 0; j <= b.length; j++) line[j] = j
  for (let i = 1; i <= a.length; i++) {
    const letter = a.charCodeAt(i - 1)
    let diagonal = i - 1
    let left = i
    line[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = line[j]!
      left = Math.min(up + 1, left + 1, diagonal + (letter === b.charCodeAt(j - 1) ? 0 : 1))
      line[j] = left
      diagonal = up
    }
  }
  return line[b.length]!
}

/** Similarity of two skeleton words, 0..1. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  const longest = Math.max(a.length, b.length)
  if (longest === 0) return 1
  return 1 - editDistance(a, b) / longest
}
