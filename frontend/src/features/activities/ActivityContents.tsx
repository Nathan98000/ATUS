/**
 * "What's included", beside a chart's other buttons: a panel over the page
 * with every activity the chart's category is made of (`contents.ts`), for a
 * visitor who wants to know exactly (the owner's choice of three designs).
 * Not offered for a single activity, nor before the lists are here. Both
 * lists are ones the page has already asked for: it sends no request.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { useActivities, useActivityPresets } from '../../api/queries'
import type { ActivitySelection } from '../../api/types'
import { LineIcon } from './ActivityIcon'
import {
  OTHER,
  activityContents,
  midSentence,
  type ActivityContents as Contents,
} from './contents'

export function ActivityContents({
  activity,
  name,
}: {
  activity: ActivitySelection
  /** The activity as the chart's title calls it. */
  name: string
}) {
  const entries = useActivities().data?.activities
  const presets = useActivityPresets().data?.presets
  const [open, setOpen] = useState(false)
  const contents = useMemo(
    () => (entries && presets ? activityContents(activity, entries, presets) : null),
    [activity, entries, presets],
  )
  if (contents === null) return null

  return (
    <>
      <button
        type="button"
        className="btn btn--small"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        What’s included
      </button>
      {open ? (
        <ContentsPanel name={name} contents={contents} onClose={() => setOpen(false)} />
      ) : null}
    </>
  )
}

/** A modal dialog of the browser's own: it keeps the focus, and gives it back to the button. */
function ContentsPanel({
  name,
  contents: { count, groups },
  onClose,
}: {
  name: string
  contents: Contents
  onClose: () => void
}) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (dialogRef.current?.open === false) dialogRef.current.showModal()
    // Its name first, not the close button; the arrow keys scroll it from here.
    headingRef.current?.focus()
  }, [])
  const close = () => dialogRef.current?.close()

  // A category of one group needs no name for it.
  const alone = groups.length === 1
  return (
    // The keyboard's way out is Escape, which the browser handles.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      className="contents-panel"
      aria-labelledby={`${id}-heading`}
      onClose={onClose}
      onClick={(event) => {
        // The page behind it: the panel's own content fills all of it.
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className="contents-panel__content">
        <header className="contents-panel__header">
          <div>
            <h2
              id={`${id}-heading`}
              className="contents-panel__title"
              ref={headingRef}
              tabIndex={-1}
            >
              What’s in {midSentence(name)}
            </h2>
            <p>
              {count} activities{alone ? '' : ` in ${groups.length} groups`}. Any of them
              counts.
            </p>
          </div>
          <button
            type="button"
            className="contents-panel__close"
            aria-label="Close"
            onClick={close}
          >
            <LineIcon className="contents-panel__cross">
              <path d="M6 6l12 12M18 6L6 18" />
            </LineIcon>
          </button>
        </header>
        {groups.map((group) => (
          <section key={group.code} className="contents-panel__group">
            {alone ? null : <h3>{group.name}</h3>}
            {group.activities.length > 0 ? (
              <ul>
                {group.activities.map((activity) => (
                  <li
                    key={activity}
                    className={activity === OTHER ? 'contents-panel__other' : undefined}
                  >
                    {activity}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </div>
    </dialog>
  )
}
