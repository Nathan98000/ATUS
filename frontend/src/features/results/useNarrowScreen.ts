/**
 * Whether the page is a phone's width (as `global.css` has it for a result:
 * 40rem), so a result's buttons follow the chart there and precede it on a
 * wide screen in the page's own order: moved by CSS alone, one of the two
 * would read and tab out of order (review round 7). The home page asks too,
 * for its one-sentence introduction.
 */
import { useSyncExternalStore } from 'react'

const NARROW = '(max-width: 40rem)'

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia?.(NARROW)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(NARROW).matches ?? false)
}
