import { useLayoutEffect, useRef, type ComponentProps, type CSSProperties } from 'react'

/** Smallest size, as a share of the normal one. Enough for the longest ayah, Al-Baqarah 282, and its translation. */
const MIN_FIT = 0.4

/**
 * A text of one style that must never lose its end: the translation, or the next ayah. A long one gets
 * smaller type until all of it fits the room the style allows.
 */
export function FitText({ children, ...props }: ComponentProps<'p'> & { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const fit = () => {
      if (!live) return
      let size = 1
      el.style.setProperty('--fit', '1')
      while (el.scrollHeight > el.clientHeight + 1 && size > MIN_FIT) {
        size -= 0.05
        el.style.setProperty('--fit', size.toFixed(2))
      }
    }
    fit()
    // the first measure may have used another font, which wraps differently
    void document.fonts?.ready.then(fit)
    const box = el.parentElement
    if (!box || typeof ResizeObserver === 'undefined') return () => void (live = false)
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => {
      live = false
      ro.disconnect()
    }
  }, [children])
  return (
    <p ref={ref} {...props} style={{ '--fit': 1 } as CSSProperties}>
      {children}
    </p>
  )
}
