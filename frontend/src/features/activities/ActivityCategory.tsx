/**
 * One category of the activity list, opened in the list's place: all of it
 * first, then the groups of activities under it, each of which can be chosen
 * whole or opened. (It was a tree inside the list, with a scrollbar of its
 * own; the owner's choice of three designs.)
 */
import { useEffect, useRef, useState } from 'react'

import type { ActivityEntry } from '../../api/types'
import { activityName } from '../../domain/describe'
import { LineIcon } from './ActivityIcon'
import type { LexiconIndex } from './lexicon'
import { plainWords } from './plainWords'

interface ChoiceProps {
  index: LexiconIndex
  /** Whether a code is the activity chosen now. */
  isCurrent: (code: string) => boolean
  onSelect: (entry: ActivityEntry) => void
}

export function ActivityCategory({
  category,
  onBack,
  ...choice
}: ChoiceProps & { category: ActivityEntry; onBack: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const name = activityName(category.name)
  const groups = choice.index.childrenOf.get(category.code) ?? []

  // The button that opened it is gone: the focus moves on to its heading. The
  // list brings itself into view (PickerPanel).
  useEffect(() => headingRef.current?.focus({ preventScroll: true }), [])

  return (
    <div className="activity-category">
      <button type="button" className="activity-category__back" onClick={onBack}>
        <Chevron />
        All activities
      </button>
      <h3 className="activity-picker__heading" ref={headingRef} tabIndex={-1}>
        {name}
      </h3>
      <ul className="activity-category__list" aria-label={name}>
        <li>
          <Choice
            {...choice}
            entry={category}
            name={`Everything in ${name.charAt(0).toLowerCase()}${name.slice(1)}`}
            hint={plainWords({ code: category.code })}
          />
        </li>
        {groups.map((group) => (
          <Group key={group.code} {...choice} group={group} alone={groups.length === 1} />
        ))}
      </ul>
    </div>
  )
}

/**
 * A group of activities: open from the start when it is its category's only
 * one, or holds the activity chosen now.
 */
function Group({
  group,
  alone,
  ...choice
}: ChoiceProps & { group: ActivityEntry; alone: boolean }) {
  const name = activityName(group.name)
  const activities = choice.index.childrenOf.get(group.code) ?? []
  // A group of one activity is that activity, near enough; search names it.
  const opens = activities.length > 1
  const [open, setOpen] = useState(
    alone || activities.some((activity) => choice.isCurrent(activity.code)),
  )

  return (
    <li>
      <div className="activity-category__group">
        <Choice {...choice} entry={group} name={name} />
        {opens ? (
          <button
            type="button"
            className="activity-category__toggle"
            aria-expanded={open}
            aria-label={`${activities.length} activities in ${name}`}
            onClick={() => setOpen(!open)}
          >
            {activities.length}
            <Chevron />
          </button>
        ) : null}
      </div>
      {opens && open ? (
        <ul className="activity-category__activities" aria-label={name}>
          {activities.map((activity) => (
            <li key={activity.code}>
              <Choice {...choice} entry={activity} name={activityName(activity.name)} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function Choice({
  entry,
  name,
  hint,
  isCurrent,
  onSelect,
}: ChoiceProps & { entry: ActivityEntry; name: string; hint?: string }) {
  const current = isCurrent(entry.code)
  return (
    <button
      type="button"
      className="activity-choice"
      aria-current={current ? 'true' : undefined}
      onClick={() => onSelect(entry)}
    >
      <span className="activity-choice__name">
        {name}
        {hint ? <span className="activity-choice__hint">{hint}</span> : null}
      </span>
      {current ? (
        <LineIcon className="activity-choice__tick">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </LineIcon>
      ) : null}
    </button>
  )
}

function Chevron() {
  return (
    <LineIcon className="activity-category__chevron">
      <path d="M9 5l7 7-7 7" />
    </LineIcon>
  )
}
