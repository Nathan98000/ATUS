/**
 * How much room the page has, where its order depends on it: moved by CSS
 * alone, one of the two orders would read and tab out of order (review
 * round 7). The widths are the ones `global.css` uses.
 */
import { useSyncExternalStore } from 'react'

const NARROW = '(max-width: 40rem)'
const STACKED = '(max-width: 55.99rem)'

function useMediaQuery(media: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.(media)
      query?.addEventListener('change', onChange)
      return () => query?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(media).matches ?? false,
  )
}

/**
 * A phone's width: a result's buttons follow the chart there and precede it
 * on a wide screen, and the home page's introduction is one sentence.
 */
export function useNarrowScreen(): boolean {
  return useMediaQuery(NARROW)
}

/**
 * No room for the controls beside the chart: the chart comes first, and the
 * controls follow it.
 */
export function useStackedControls(): boolean {
  return useMediaQuery(STACKED)
}
