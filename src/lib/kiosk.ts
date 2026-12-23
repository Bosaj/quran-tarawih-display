import type { Lang } from './i18n.ts'

export type KioskTheme = 'oled' | 'emerald' | 'mushaf'

export interface KioskConfig {
  kiosk: boolean
  theme: KioskTheme
  /** Text size in percent. The verse already fills the screen, so a larger size turns the pages of long ayat sooner. */
  scale: number
  burnInProtection: boolean
  /** Shown until the technician's page sends its own mosque name. */
  mosque: string
  /** Language of the waiting message. A display on its own has nobody to choose it, so a kiosk starts in Arabic. */
  lang: Lang | null
}

const THEMES: readonly KioskTheme[] = ['oled', 'emerald', 'mushaf']
export const MIN_SCALE = 80
export const MAX_SCALE = 150
export const clampScale = (n: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(n)))

/** Options of a display link, written after the page: #/screen?kiosk=1&theme=emerald&scale=120 */
export function parseKioskConfig(hash: string = location.hash): KioskConfig {
  const at = hash.indexOf('?')
  const params = new URLSearchParams(at >= 0 ? hash.slice(at + 1) : '')
  const on = (name: string, byDefault: boolean) => (params.has(name) ? !['0', 'false'].includes(params.get(name) ?? '') : byDefault)
  const kiosk = on('kiosk', false)
  const theme = (params.get('theme') ?? '').toLowerCase() as KioskTheme
  const scale = Number(params.get('scale') || 100)
  const lang = params.get('lang')
  return {
    kiosk,
    theme: THEMES.includes(theme) ? theme : 'oled',
    scale: Number.isFinite(scale) ? clampScale(scale) : 100,
    burnInProtection: on('burnin', true),
    mosque: params.get('mosque')?.trim() ?? '',
    lang: lang === 'ar' || lang === 'fr' || lang === 'en' ? lang : kiosk ? 'ar' : null,
  }
}

const OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [2, 1],
  [1, 2],
  [0, 2],
  [-1, 2],
  [-2, 1],
  [-1, 0],
]

/** Moves the picture by 1 or 2 pixels each minute, so the surah name does not mark an OLED or LED screen over a long prayer. */
export function burnInOffset(minute: number): { x: number; y: number } {
  const [x, y] = OFFSETS[Math.floor(minute) % OFFSETS.length] ?? [0, 0]
  return { x, y }
}

export const nextKioskTheme = (current: KioskTheme): KioskTheme => THEMES[(THEMES.indexOf(current) + 1) % THEMES.length] ?? 'oled'
