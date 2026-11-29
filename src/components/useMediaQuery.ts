import { useEffect, useMemo, useState } from 'react'

/** Skip mounting responsive decoration while CSS hides it. Keep the CSS fallback on older clients. */
export function useMediaQuery(query: string, fallback: boolean): boolean {
  const media = useMemo(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null,
  [query])
  const [matches, setMatches] = useState(() => media?.matches ?? fallback)

  useEffect(() => {
    if (!media) return
    const sync = () => setMatches(media.matches)

    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', sync)
      sync()
      return () => media.removeEventListener('change', sync)
    }

    media.addListener?.(sync)
    sync()
    return () => media.removeListener?.(sync)
  }, [media])

  return matches
}
