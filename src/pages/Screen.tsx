import { useEffect, useRef, useState } from 'react'
import { ScreenBody } from '../components/ScreenBody.tsx'
import { initialLang } from '../lib/i18n.ts'
import { burnInOffset, clampScale, nextKioskTheme, parseKioskConfig, type KioskTheme } from '../lib/kiosk.ts'
import { INITIAL_SCREEN, openLink, type Command, type Link, type ScreenState } from '../lib/link.ts'
import { useCorpus } from '../lib/useCorpus.ts'

/** The window on the projector, or a TV or Raspberry Pi of its own. It only shows what the technician's page sends. */
export function Screen() {
  const [kiosk] = useState(() => parseKioskConfig())
  const [state, setState] = useState<ScreenState>(INITIAL_SCREEN)
  const [theme, setTheme] = useState<KioskTheme>(kiosk.theme)
  const [scale, setScale] = useState(kiosk.scale)
  const [minute, setMinute] = useState(0)
  const corpus = useCorpus(state.riwaya)
  const link = useRef<Link | null>(null)
  const [idleCursor, setIdleCursor] = useState(kiosk.kiosk)

  useEffect(() => {
    const l = openLink((m) => {
      if (m.type === 'state') setState(m.state)
    })
    link.current = l
    l.send({ type: 'hello' })
    return () => l.close()
  }, [])

  useEffect(() => {
    const send = (command: Command) => link.current?.send({ type: 'command', command })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') void document.documentElement.requestFullscreen?.().catch(() => {})
      if (e.key === 'ArrowLeft') send('next') // the page reads right to left
      if (e.key === 'ArrowRight') send('prev')
      if (e.key === 'b' || e.key === 'B') send('blank')
      if (e.key === 't' || e.key === 'T') setTheme((cur) => nextKioskTheme(cur))
      if (e.key === '+' || e.key === '=') setScale((s) => clampScale(s + 5))
      if (e.key === '-' || e.key === '_') setScale((s) => clampScale(s - 5))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!kiosk.burnInProtection) return
    const interval = setInterval(() => setMinute((n) => n + 1), 60_000)
    return () => clearInterval(interval)
  }, [kiosk.burnInProtection])

  // A display must not dim or sleep in the middle of a rak'ah
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null
    const take = () => {
      const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
      wl?.request('screen')
        .then((l) => {
          lock = l
        })
        .catch(() => {})
    }
    take()
    const again = () => {
      if (document.visibilityState === 'visible') take()
    }
    document.addEventListener('visibilitychange', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      void lock?.release().catch(() => {})
    }
  }, [])

  // No mouse pointer over the verse. On a kiosk it is hidden from the start
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const moved = () => {
      setIdleCursor(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdleCursor(true), 2500)
    }
    if (!kiosk.kiosk) moved()
    window.addEventListener('pointermove', moved)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', moved)
    }
  }, [kiosk.kiosk])

  const { x, y } = burnInOffset(minute)

  return (
    <div
      data-theme={theme}
      className={`screen fixed inset-0 ${idleCursor ? 'cursor-none' : ''}`}
      onDoubleClick={() => void document.documentElement.requestFullscreen?.().catch(() => {})}
    >
      {/* only the inside moves: moving the whole page would add scroll bars */}
      <div className="h-full w-full" style={{ transform: x || y ? `translate(${x}px, ${y}px)` : undefined }}>
        <ScreenBody corpus={corpus} state={{ ...state, mosque: state.mosque || kiosk.mosque }} lang={kiosk.lang ?? initialLang()} scale={scale / 100} />
      </div>
    </div>
  )
}
