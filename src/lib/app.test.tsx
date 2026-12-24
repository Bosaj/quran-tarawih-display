import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'
import { pageFor } from '../components/AyahView.tsx'
import { ScreenBody } from '../components/ScreenBody.tsx'
import { buildCorpus, type CorpusFile } from './corpus.ts'
import { Engine, progressKey, readProgress } from './engine.ts'
import { STRINGS, statusLabel } from './i18n.ts'
import { getJson } from './getJson.ts'
import { burnInOffset, parseKioskConfig } from './kiosk.ts'
import { INITIAL_SCREEN, type ScreenState } from './link.ts'
import { downsample, type Recognizer, type RecognizerEvents } from './recognizers.ts'
import { translationFor } from './useCorpus.ts'

const load = (id: string) => JSON.parse(readFileSync(`public/data/${id}.json`, 'utf8')) as CorpusFile
const corpus = buildCorpus(load('warsh'))
const hafs = buildCorpus(load('hafs'))
const index = (c: typeof corpus, s: number, a: number) => c.ayahs.findIndex((r) => r[0] === s && r[1] === a)

class FakeRecognizer implements Recognizer {
  events?: RecognizerEvents
  stopped = false
  async start(events: RecognizerEvents) {
    this.events = events
  }
  stop() {
    this.stopped = true
  }
}

const textOf = (s: number, a: number) => corpus.ayahs[index(corpus, s, a)]![4]

describe('Engine', () => {
  beforeEach(() => localStorage.clear())

  async function started() {
    const onChange = vi.fn()
    const engine = new Engine(onChange)
    engine.useCorpus(corpus)
    const rec = new FakeRecognizer()
    await engine.start(rec)
    return { engine, rec, onChange }
  }

  it('turns recogniser text into a verse on the screen', async () => {
    const { engine, rec } = await started()
    expect(engine.view.screen.status).toBe('searching')
    rec.events!.text(`${textOf(67, 1)} ${textOf(67, 2)}`)
    const row = corpus.ayahs[engine.view.screen.ayah]
    expect(row?.[0]).toBe(67)
    expect(engine.view.screen.status).toBe('locked')
    expect(engine.view.screen.token).toBeGreaterThan(0)
    expect(engine.view.heard).toContain('تبارك'.slice(0, 1))
  })

  it('remembers the running place for tomorrow, but not Al-Fatiha', async () => {
    const { rec } = await started()
    rec.events!.text(`${textOf(67, 1)} ${textOf(67, 2)}`)
    const saved = readProgress('warsh')
    expect(corpus.ayahs[saved!.ayah]?.[0]).toBe(67)
    rec.events!.text(`${textOf(1, 1)} ${textOf(1, 2)} ${textOf(1, 3)} ${textOf(1, 4)}`)
    expect(corpus.ayahs[readProgress('warsh')!.ayah]?.[0]).toBe(67)
    expect(localStorage.getItem(progressKey('warsh'))).toContain('"at"')
  })

  it('lets the technician correct by hand, and pause following', async () => {
    const { engine, rec } = await started()
    rec.events!.text(`${textOf(67, 1)} ${textOf(67, 2)}`)
    const here = engine.view.screen.ayah
    engine.command('next')
    expect(engine.view.screen.ayah).toBe(here + 1)
    engine.command('prev')
    engine.command('prev')
    expect(engine.view.screen.ayah).toBe(here - 1)
    engine.command('freeze')
    expect(engine.view.screen.status).toBe('frozen')
    rec.events!.text(`${textOf(36, 1)} ${textOf(36, 2)} ${textOf(36, 3)} ${textOf(36, 4)}`)
    expect(engine.view.screen.ayah).toBe(here - 1)
    engine.command('freeze')
    rec.events!.text(`${textOf(36, 1)} ${textOf(36, 2)} ${textOf(36, 3)} ${textOf(36, 4)} ${textOf(36, 5)}`)
    expect(corpus.ayahs[engine.view.screen.ayah]?.[0]).toBe(36)
  })

  it('blanks the screen and can stop', async () => {
    const { engine, rec } = await started()
    engine.command('blank')
    expect(engine.view.screen.blank).toBe(true)
    engine.command('blank')
    expect(engine.view.screen.blank).toBe(false)
    engine.stop()
    expect(rec.stopped).toBe(true)
    expect(engine.view.listening).toBe(false)
    expect(engine.view.screen.status).toBe('idle')
  })

  it('tells the technician that the computer is too slow, and never the mosque screen', async () => {
    const { engine, rec } = await started()
    const before = JSON.stringify(engine.view.screen)
    for (let i = 0; i < 3; i++) rec.events!.time!(5000)
    expect(engine.view.slow).toBe(true)
    expect(JSON.stringify(engine.view.screen)).toBe(before)
    for (let i = 0; i < 5; i++) rec.events!.time!(1500)
    expect(engine.view.slow).toBe(false)
    for (let i = 0; i < 5; i++) rec.events!.time!(5000)
    engine.stop()
    expect(engine.view.slow).toBe(false)
  })

  it('reports recogniser errors and stops', async () => {
    const { engine, rec } = await started()
    rec.events!.error('mic')
    expect(engine.view.error).toBe('mic')
    expect(engine.view.listening).toBe(false)
  })
})

describe('Display screen', () => {
  const state = (patch: Partial<ScreenState>): ScreenState => ({ ...INITIAL_SCREEN, ...patch })

  it('waits with the mosque name until a verse is found', () => {
    render(<ScreenBody corpus={corpus} state={state({ mosque: 'مسجد الأندلس' })} lang="ar" />)
    expect(screen.getByTestId('screen-idle')).toHaveTextContent('مسجد الأندلس')
    expect(screen.getByTestId('screen-idle')).toHaveTextContent(STRINGS.ar.idleTitle)
  })

  it('draws the verse unaltered, with surah, juz and page', () => {
    const i = index(corpus, 67, 1)
    const { container } = render(<ScreenBody corpus={corpus} state={state({ ayah: i, token: 2 })} lang="fr" />)
    const el = screen.getByTestId('screen-ayah')
    expect(el).toHaveAttribute('data-ref', '67:1')
    expect(el).toHaveTextContent('سورة')
    const shown = [...container.querySelectorAll('.ayah-box p span')].map((s) => s.textContent?.trim()).join(' ')
    expect(shown).toBe(corpus.ayahs[i]![4].split(/[\s ]+/u).filter(Boolean).join(' '))
    expect(container.querySelectorAll('.word-read')).toHaveLength(2)
    expect(container.querySelector('.ayah-box p')).toHaveClass('font-warsh')
  })

  it('shows nothing at all when blanked', () => {
    render(<ScreenBody corpus={corpus} state={state({ ayah: 5, blank: true })} lang="ar" />)
    expect(screen.getByTestId('screen-blank')).toBeEmptyDOMElement()
  })

  it('shows the next ayah when asked', () => {
    const i = index(corpus, 67, 1)
    const { container } = render(<ScreenBody corpus={corpus} state={state({ ayah: i, showNext: true })} lang="ar" />)
    expect(container.querySelector('.screen-next')?.textContent).toBe(corpus.ayahs[i + 1]![4])
  })
})

describe('Long ayat', () => {
  it('turn pages one word early', () => {
    const pages = [0, 40, 80]
    expect(pageFor(pages, 0)).toBe(0)
    expect(pageFor(pages, 38)).toBe(0)
    expect(pageFor(pages, 39)).toBe(1)
    expect(pageFor(pages, 90)).toBe(2)
  })
})

describe('Translations', () => {
  const verses = JSON.parse(readFileSync('public/data/tr-fr.json', 'utf8')) as string[]
  const warshToKufi = JSON.parse(readFileSync('public/data/warsh-kufi.json', 'utf8')) as [number, number][]
  const t = { verses, warshToKufi }

  it('line up with Hafs verse for verse', () => {
    expect(verses).toHaveLength(6236)
    expect(translationFor(t, 'hafs', index(hafs, 112, 1))).toContain('Allah')
    expect(translationFor(t, 'hafs', 0)).toBe(verses[0])
  })

  it('follow the Warsh verse division', () => {
    expect(warshToKufi).toHaveLength(6214)
    // Warsh 1:1 is "al-hamdu lillah": Hafs counts the Basmala first, so it is Hafs 1:2
    expect(warshToKufi[0]).toEqual([1, 1])
    // Warsh 2:1 joins Hafs 2:1 and 2:2
    const i = index(corpus, 2, 1)
    expect(warshToKufi[i]).toEqual([index(hafs, 2, 1), index(hafs, 2, 2)])
    expect(translationFor(t, 'warsh', i)).toBe(`${verses[index(hafs, 2, 1)]} ${verses[index(hafs, 2, 2)]}`)
  })

  it('never goes backward and covers every verse but the Basmala', () => {
    const seen = new Set<number>()
    warshToKufi.forEach(([a, b], i) => {
      expect(b).toBeGreaterThanOrEqual(a)
      if (i) expect(a).toBeGreaterThanOrEqual(warshToKufi[i - 1]![0])
      for (let k = a; k <= b; k++) seen.add(k)
    })
    expect(seen.size).toBe(6235)
    expect(seen.has(0)).toBe(false)
  })
})

describe('Audio and strings', () => {
  it('downsamples any sound card rate to 16 kHz', () => {
    const in48 = new Float32Array(4800).fill(0.5)
    const out = downsample(in48, 48000)
    expect(out).toHaveLength(1600)
    expect(out[10]).toBeCloseTo(0.5)
    const same = new Float32Array(160)
    expect(downsample(same, 16000)).toBe(same)
  })

  it('has every string in all three languages', () => {
    const keys = Object.keys(STRINGS.ar).sort()
    expect(Object.keys(STRINGS.fr).sort()).toEqual(keys)
    expect(Object.keys(STRINGS.en).sort()).toEqual(keys)
    for (const lang of ['ar', 'fr', 'en'] as const) for (const k of keys) expect(STRINGS[lang][k as keyof typeof STRINGS.ar], `${lang}.${k}`).toBeTruthy()
  })

  it('names every status', () => {
    expect(statusLabel('locked', STRINGS.en)).toBe(STRINGS.en.statusLocked)
    expect(statusLabel('idle', STRINGS.fr)).toBe(STRINGS.fr.statusIdle)
  })
})

describe('A screen of its own (#3)', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('fetch', async (path: string) => new Response(readFileSync(`public${path}`)))
  })
  afterEach(() => {
    cleanup()
    location.hash = ''
    vi.unstubAllGlobals()
  })
  const open = (hash: string) => {
    location.hash = hash
    return render(<App />)
  }

  it('opens the display, never the technician page, from a link with options', () => {
    const { container } = open('#/screen?kiosk=1&theme=emerald&scale=120&mosque=Al+Qaraouiyine')
    expect(container.querySelector('.screen')).toHaveAttribute('data-theme', 'emerald')
    expect(container.querySelector('.screen')).toHaveClass('cursor-none')
    expect(screen.getByTestId('screen-idle')).toHaveTextContent('Al Qaraouiyine')
    expect(screen.getByTestId('screen-idle')).toHaveTextContent(STRINGS.ar.idleTitle)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('still opens the three pages from plain links', () => {
    expect(open('#/screen').container.querySelector('.screen')).not.toBeNull()
    cleanup()
    open('#/remote')
    expect(screen.getByText(STRINGS.en.remoteWaiting)).toBeInTheDocument()
    cleanup()
    open('')
    expect(screen.getByRole('button', { name: STRINGS.en.startListening })).toBeInTheDocument()
  })

  it('changes theme and size with the keyboard, within limits', () => {
    const { container } = open('#/screen?scale=145')
    const el = container.querySelector('.screen')!
    const size = () => (container.querySelector('.screen-body') as HTMLElement).style.getPropertyValue('--screen-scale')
    const press = (key: string) => fireEvent.keyDown(window, { key })
    press('t')
    expect(el).toHaveAttribute('data-theme', 'emerald')
    press('t')
    expect(el).toHaveAttribute('data-theme', 'mushaf')
    press('t')
    expect(el).toHaveAttribute('data-theme', 'oled')
    press('+')
    press('+')
    expect(size()).toBe('1.5')
    for (let i = 0; i < 30; i++) press('-')
    expect(size()).toBe('0.8')
  })

  it('ignores options it does not know', () => {
    expect(parseKioskConfig('#/screen')).toEqual({ kiosk: false, theme: 'oled', scale: 100, burnInProtection: true, mosque: '', lang: null })
    expect(parseKioskConfig('#/screen?kiosk=1&theme=pink&scale=abc&burnin=0&lang=de')).toEqual({ kiosk: true, theme: 'oled', scale: 100, burnInProtection: false, mosque: '', lang: 'ar' })
    expect(parseKioskConfig('#/screen?kiosk=0&scale=900&lang=fr')).toMatchObject({ kiosk: false, scale: 150, lang: 'fr' })
  })

  it('moves the picture by two pixels at most and comes back', () => {
    const seen = Array.from({ length: 9 }, (_, i) => burnInOffset(i))
    for (const o of seen) expect(Math.max(Math.abs(o.x), Math.abs(o.y))).toBeLessThanOrEqual(2)
    expect(seen[8]).toEqual(seen[0])
    expect(new Set(seen.map((o) => `${o.x},${o.y}`)).size).toBe(8)
  })

  it('keeps trying to load the text while the network is down', async () => {
    vi.useFakeTimers()
    const answers = [() => Promise.reject(new TypeError('network')), async () => new Response('busy', { status: 503 }), async () => new Response('[1]')]
    const fetched = vi.fn(() => answers.shift()!())
    vi.stubGlobal('fetch', fetched)
    const got = getJson<number[]>('/data/warsh.json')
    await vi.advanceTimersByTimeAsync(4000)
    vi.useRealTimers()
    expect(await got).toEqual([1])
    expect(fetched).toHaveBeenCalledTimes(3)
  })

  it('has readable colours in every theme', () => {
    const css = readFileSync('src/index.css', 'utf8').replaceAll('\r', '')
    const vars = (block: string) => Object.fromEntries([...(css.split(block)[1] ?? '').split('}')[0]!.matchAll(/--screen-([a-z]+): (#[0-9a-f]+)/g)].map((m) => [m[1], m[2]!]))
    const base = { ...vars('.screen,\n.preview {'), accent: '#e3bb6a' }
    const lum = (hex: string) => {
      const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1)
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
    for (const theme of [{}, vars("[data-theme='emerald'] {"), vars("[data-theme='mushaf'] {")]) {
      const c: Record<string, string> = { ...base, ...theme }
      expect(Object.keys(c)).toHaveLength(8)
      for (const k of Object.keys(c)) if (k !== 'bg') expect(contrast(c[k]!, c.bg!), `${c.bg} ${k}`).toBeGreaterThan(4.5)
      expect(contrast(c.read!, c.bg!)).toBeGreaterThan(contrast(c.ahead!, c.bg!))
    }
  })
})

describe("The technician's page", () => {
  /** Stands for the recogniser's worker: the test says what it answers. */
  let worker: { onmessage?: (e: { data: unknown }) => void } | null = null
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('tarawih:lang', JSON.stringify('en'))
    vi.stubGlobal('fetch', async (path: string) => new Response(readFileSync(`public${path}`)))
    vi.stubGlobal(
      'Worker',
      class {
        onmessage?: (e: { data: unknown }) => void
        constructor() {
          worker = this
        }
        postMessage() {}
        terminate() {}
      },
    )
    vi.stubGlobal(
      'AudioContext',
      class {
        sampleRate = 16000
        audioWorklet = { addModule: async () => {} }
        createMediaStreamSource = () => ({ connect: () => {} })
        resume = async () => {}
        close = async () => {}
      },
    )
    vi.stubGlobal(
      'AudioWorkletNode',
      class {
        port = {}
      },
    )
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }), enumerateDevices: async () => [] } })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    delete (navigator as { mediaDevices?: unknown }).mediaDevices
  })
  const startButton = () => screen.getByRole('button', { name: STRINGS.en.startListening })

  it('warns when the computer is too slow, and takes the warning back', async () => {
    render(<App />)
    await waitFor(() => expect(startButton()).toBeEnabled())
    fireEvent.click(startButton())
    await waitFor(() => expect(worker).not.toBeNull())
    const answer = (data: unknown) => act(() => worker!.onmessage!({ data }))
    answer({ type: 'ready' })
    expect(screen.queryByText(STRINGS.en.slow)).toBeNull()
    for (let i = 0; i < 3; i++) answer({ type: 'done', ms: 4200 })
    expect(screen.getByText(STRINGS.en.slow)).toBeInTheDocument()
    expect(screen.getByTestId('screen-idle')).not.toHaveTextContent('slow') // the picture sent to the mosque
    for (let i = 0; i < 3; i++) answer({ type: 'done', ms: 1200 })
    expect(screen.queryByText(STRINGS.en.slow)).toBeNull()
  })

  it('asks for the place before the prayer, and leads to it', async () => {
    render(<App />)
    await waitFor(() => expect(startButton()).toBeEnabled())
    expect(screen.getByText(STRINGS.en.placeHint)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: STRINGS.en.startChoose }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: STRINGS.en.surah })).toHaveFocus())
    expect(screen.queryByText(STRINGS.en.placeHint)).toBeNull()
  })
})
