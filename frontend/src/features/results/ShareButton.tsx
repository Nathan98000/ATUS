import { useEffect, useRef, useState } from 'react'

/**
 * Copies the chart's (shareable) URL. The URL alone reproduces the analysis —
 * no account, no server-side state. It is the page's own address, except
 * where the page passes the chart's `path` (`/explore`, whose first chart
 * changes with a new survey year).
 */
export function ShareButton({ path }: { path?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const link = () =>
    path === undefined ? window.location.href : new URL(path, window.location.origin).href

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link())
      setState('copied')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('manual')
    }
  }

  return (
    <span className="share-button">
      <button type="button" className="btn btn--small" onClick={copy}>
        Copy link
      </button>
      <output className={state === 'copied' ? 'share-button__status' : 'visually-hidden'}>
        {state === 'copied' ? 'Link copied.' : ''}
      </output>
      {state === 'manual' ? (
        <input
          type="text"
          readOnly
          aria-label="Link to this chart — copy it manually"
          value={link()}
          onFocus={(event) => event.target.select()}
          style={{ maxWidth: '16rem' }}
        />
      ) : null}
    </span>
  )
}
