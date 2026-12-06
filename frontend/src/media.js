import { useSyncExternalStore } from 'react'

// true enquanto a media query casar (ex.: '(min-width: 768px)', o `md` do Tailwind)
export function useMediaQuery(query) {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}
