import { type RefObject, useLayoutEffect, useState, useSyncExternalStore } from 'react'

/** How wide an element is now, in pixels. */
export const useWidth = (element: RefObject<HTMLElement | null>): number => {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const itself = element.current!
    const measure = () => setWidth(itself.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(itself)
    measure()
    return () => observer.disconnect()
  }, [element])
  return width
}

/** Whether a media query holds, such as `(min-width: 64rem)`. */
export const useMedia = (query: string): boolean =>
  useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query)
      media.addEventListener('change', changed)
      return () => media.removeEventListener('change', changed)
    },
    () => matchMedia(query).matches,
  )
