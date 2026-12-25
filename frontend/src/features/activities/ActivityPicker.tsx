/**
 * Activity selection: search, popular choices, and hierarchical browsing of
 * the harmonized lexicon — all driven by the activities API. Selecting a
 * 2- or 4-digit tier means the tier and all of its descendants; the picker
 * says so explicitly ("Everything in household activities") rather than
 * pretending every code is one activity.
 *
 * The popular choices are tiles, a drawing and a name each, over the
 * categories by name alone; a category opens in their place
 * (`ActivityCategory`). Search finds the presets and everyday words too
 * ("tv", "chores"; `synonyms.ts`), and says what each result covers, in a
 * few everyday words (`plainWords.ts`).
 *
 * The choice reads as one more menu of the chart's controls; its list needs
 * more room than their column, so it opens over the chart beside them, and
 * in the column's place where the controls are below the chart (review
 * round 7).
 *
 * The search results implement the WAI-ARIA combobox/listbox pattern, which
 * a native <select> cannot express — the two rules below flag exactly that
 * pattern, so they are disabled for this file only.
 */
/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role */
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { refetchFailed, useActivities, useActivityPresets } from '../../api/queries'
import type { ActivityEntry, ActivitySelection } from '../../api/types'
import { dayPart } from '../../domain/dayParts'
import { useStackedControls } from '../../components/useScreen'
import { activityName, offeredPresets } from '../../domain/describe'
import { stableActivity, type PresetDefinition } from '../results/partial2020'
import { ActivityCategory } from './ActivityCategory'
import { ActivityIcon, LineIcon } from './ActivityIcon'
import { buildLexiconIndex, includedList, type LexiconIndex } from './lexicon'
import { plainWords } from './plainWords'
import { matchingSynonyms } from './synonyms'

/**
 * Top-level categories people ask about that no preset covers, offered
 * beside the presets: volunteering, sports and exercise, caring for
 * household members, shopping. A choice selects the category exactly as
 * browsing to it does, which the snapshot holds for every top-level
 * category (its latest year and its full trend).
 */
const POPULAR_CATEGORIES = ['15', '13', '03', '07']

/**
 * Presets that read as another popular one's twin: "Household activities"
 * beside "Housework", and "Working and work-related activities" beside
 * "Working (main and other jobs)" (review round 7). Search still finds both
 * of each pair.
 */
const POPULAR_TWINS = ['household_activities_bls_table', 'work_related_bls_table']

/** "Includes sleeping; sleeplessness", or '' when nothing is known. */
function includesHint(included: Parameters<typeof includedList>[0]): string {
  const list = includedList(included)
  return list === '' ? '' : `Includes ${list}`
}

/** "1 activity", "27 activities". */
function activityCount(count: number): string {
  return `${count} ${count === 1 ? 'activity' : 'activities'}`
}

interface ActivityPickerProps {
  value: ActivitySelection
  onChange: (selection: ActivitySelection) => void
  error?: string
}

export function ActivityPicker({ value, onChange, error }: ActivityPickerProps) {
  const id = useId()
  const activities = useActivities()
  const presets = useActivityPresets()
  const [open, setOpen] = useState(false)
  const pickerRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // Over the chart, or in the page's own flow where the controls are below it.
  const over = !useStackedControls()

  const index = useMemo(
    () => (activities.data ? buildLexiconIndex(activities.data.activities) : null),
    [activities.data],
  )
  const presetList = presets.data?.presets ?? []

  const close = () => {
    setOpen(false)
    toggleRef.current?.focus()
  }
  const select = (selection: ActivitySelection) => {
    onChange(selection)
    close()
  }

  // The lists are fetched once per page and never refetched in the
  // background, so a failed one is fetched again only from here: when the
  // panel opens, and from its "Try again" (review round 2).
  const retryFailedLists = () => refetchFailed(activities, presets)

  // The panel opens where there is room for all of it.
  useEffect(() => {
    if (open) panelRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [open])

  // On the document, so the search box clears itself first (its own Escape).
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setOpen(false)
      toggleRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  // Over the chart it hides what is under it, so it closes when the visitor
  // moves on: a click elsewhere, or Tab past its end. In the page's flow it
  // stays: closing would pull the page up from under a finger.
  const closesByItself = open && over
  useEffect(() => {
    if (!closesByItself) return
    const outside = (target: EventTarget | null) =>
      target instanceof Node && pickerRef.current?.contains(target) === false
    const onLeave = (event: Event) => {
      if (outside(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onLeave)
    document.addEventListener('focusin', onLeave)
    return () => {
      document.removeEventListener('pointerdown', onLeave)
      document.removeEventListener('focusin', onLeave)
    }
  }, [closesByItself])

  const { name, codesNote } = selected(value, index, presetList)
  return (
    <div className="field activity-picker" ref={pickerRef}>
      <span className="field__label" id={`${id}-label`}>
        Activity
      </span>
      <button
        ref={toggleRef}
        type="button"
        className="activity-picker__toggle"
        aria-labelledby={`${id}-label ${id}-name`}
        aria-describedby={codesNote ? `${id}-codes` : undefined}
        aria-expanded={open}
        onClick={() => {
          if (!open) retryFailedLists()
          setOpen(!open)
        }}
      >
        <span id={`${id}-name`}>{name}</span>
      </button>
      {codesNote ? (
        <p className="field-hint" id={`${id}-codes`}>
          {codesNote}
        </p>
      ) : null}
      {error ? <p className="error-text">{error}</p> : null}
      {open ? (
        <div
          className="activity-picker__panel"
          ref={panelRef}
          role="group"
          aria-label="Choose an activity"
        >
          <button
            type="button"
            className="activity-picker__close"
            aria-label="Close the activity list"
            onClick={close}
          >
            <span aria-hidden="true">×</span>
          </button>
          {activities.isPending || presets.isPending ? (
            <output className="field-hint" style={{ display: 'block' }}>
              Loading the activity list…
            </output>
          ) : activities.isError || !index ? (
            <>
              <p className="error-text">The activity list could not be loaded.</p>
              <button
                type="button"
                className="btn btn--small"
                onClick={() => {
                  // The button is replaced by the loading text: keep focus beside it.
                  toggleRef.current?.focus()
                  retryFailedLists()
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <PickerPanel
              index={index}
              presets={presetList}
              // A chart's own link names a preset's codes, not the preset.
              value={stableActivity(value, presetList)}
              over={over}
              panelRef={panelRef}
              onSelect={select}
              onClose={close}
            />
          )}
        </div>
      ) : null}
    </div>
  )
}

/**
 * The selected activity's name. What it covers is said in the list, not under
 * the menu (the owner's choice); only a link's own selection of codes, whose
 * name may be anything (R14), has a note there: how many codes it is.
 */
function selected(
  selection: ActivitySelection,
  index: LexiconIndex | null,
  presets: readonly PresetDefinition[],
): { name: string; codesNote?: string } {
  // A chart's own link names a preset's codes, not the preset.
  const value = stableActivity(selection, presets)
  if (value.preset != null) {
    const preset = presets.find((candidate) => candidate.name === value.preset)
    return { name: activityName(preset?.label ?? value.preset) }
  }
  const codes = value.include ?? []
  // Opened from a bar of the home page's whole day (review round 7), under
  // its bar's name: the survey's own name for one code would leave out what
  // the part leaves out ("Personal care, including sleep").
  const part = dayPart(value)
  if (part !== undefined) return { name: part.name }
  const excluded = value.exclude?.length ?? 0
  // A link's exclusions are said, so its one code is not named alone.
  if (codes.length === 1 && excluded === 0 && index) {
    const code = codes[0] as string
    const entry = index.byCode.get(code)
    return { name: entry ? activityName(entry.name) : `Activity ${code}` }
  }
  return {
    name: value.label != null ? activityName(value.label) : 'Custom selection',
    codesNote: `${codes.length} ${codes.length === 1 ? 'code' : 'codes'}${excluded > 0 ? `, ${excluded} excluded` : ''}`,
  }
}

function presetHint(preset: PresetDefinition, index: LexiconIndex | null): string {
  return (
    plainWords({ preset: preset.name }) ||
    (index ? includesHint(index.included(preset.include, preset.exclude)) : '')
  )
}

/** One choice in the search results: a preset or an entry of the lexicon. */
interface PickerOption {
  key: string
  name: string
  /** The path above an entry, outermost first. */
  path: string[]
  hint: string
  /** Whether "Popular activities" lists it, as far as the presets go. */
  popular?: boolean
  selection: ActivitySelection
}

/** Whether a choice of the list is the activity chosen now, by what it covers. */
function isChosen(choice: ActivitySelection, value: ActivitySelection): boolean {
  if (choice.preset != null || value.preset != null) return choice.preset === value.preset
  return (
    (value.exclude?.length ?? 0) === 0 &&
    value.include?.length === 1 &&
    value.include[0] === choice.include?.[0]
  )
}

function PickerPanel({
  index,
  presets,
  value,
  over,
  panelRef,
  onSelect,
  onClose,
}: {
  index: LexiconIndex
  presets: readonly PresetDefinition[]
  value: ActivitySelection
  /** Over the chart, or in the page's own flow below it. */
  over: boolean
  panelRef: React.RefObject<HTMLDivElement | null>
  onSelect: (selection: ActivitySelection) => void
  onClose: () => void
}) {
  const listboxId = useId()
  const searchRef = useRef<HTMLInputElement>(null)
  const browseRef = useRef<HTMLHeadingElement>(null)
  const leftRef = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  // The category open in the list's place, and the one last left.
  const [category, setCategory] = useState<ActivityEntry | null>(null)
  const [left, setLeft] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const offered = useMemo(() => offeredPresets(presets), [presets])

  // A phone's keyboard would cover the list as it opens.
  useEffect(() => {
    if (over) searchRef.current?.focus()
  }, [over])

  // A category is as long as what it holds: the list comes back into view,
  // from its top where it is longer than the screen.
  useEffect(() => {
    if (category === null && left === '') return
    panelRef.current?.scrollIntoView?.({ block: over ? 'nearest' : 'start' })
  }, [category, left, over, panelRef])

  const presetOption = (preset: PresetDefinition): PickerOption => ({
    key: `preset-${preset.name}`,
    name: activityName(preset.label),
    path: [],
    hint: presetHint(preset, index),
    popular: !POPULAR_TWINS.includes(preset.name),
    selection: { preset: preset.name },
  })
  const entryOption = (entry: ActivityEntry): PickerOption => ({
    key: `code-${entry.code}`,
    name: activityName(entry.name),
    path: index.pathOf(entry.code).map((ancestor) => activityName(ancestor.name)),
    hint:
      entry.level < 3 ? `Includes ${activityCount(index.offeredLeafCount(entry.code))}` : '',
    selection: { include: [entry.code], label: entry.name },
  })

  // Presets first (by name, then by an everyday word), then entries an
  // everyday word points to, then the lexicon's own matches.
  const results = ((): PickerOption[] => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return []
    const synonyms = matchingSynonyms(needle)
    // A word that starts with the query ranks before one that only contains
    // it (review round 6: "work" listed Housework before Working).
    const startsWord = new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
    const byName = offered
      .filter((preset) => activityName(preset.label).toLowerCase().includes(needle))
      .sort(
        (a, b) =>
          Number(!startsWord.test(activityName(a.label).toLowerCase())) -
          Number(!startsWord.test(activityName(b.label).toLowerCase())),
      )
    // In the synonym's own order: "chores" means housework before all
    // household activities.
    const bySynonym = synonyms
      .flatMap((synonym) => synonym.presets ?? [])
      .flatMap((name) => offered.filter((preset) => preset.name === name))
    const entries = [
      ...synonyms
        .flatMap((synonym) => synonym.codes ?? [])
        .flatMap((code) => {
          const entry = index.byCode.get(code)
          return entry && index.offeredLeafCount(code) > 0 ? [entry] : []
        }),
      ...index.search(needle),
    ]
    const options = [...byName, ...bySynonym].map(presetOption)
    for (const entry of entries) options.push(entryOption(entry))
    const seen = new Set<string>()
    return options
      .filter((option) => {
        if (seen.has(option.key)) return false
        seen.add(option.key)
        return true
      })
      .slice(0, 30)
  })()

  // Option ids are keyed by what they select (not list position) so
  // aria-activedescendant changes value as the results change — screen
  // readers then re-announce the active option while the user types.
  const optionId = (key: string) => `${listboxId}-option-${key}`
  const activeOptionId =
    query.trim() === ''
      ? undefined
      : results.length === 0
        ? `${listboxId}-no-results`
        : results[activeIndex]
          ? optionId(results[activeIndex].key)
          : undefined

  // Keep the active option visible inside the scrollable listbox.
  useEffect(() => {
    if (activeOptionId) {
      document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [activeOptionId])

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (query !== '') setQuery('')
      else onClose()
      return
    }
    // Enter chooses here; it never sends the form the box is in.
    if (event.key === 'Enter') event.preventDefault()
    if (results.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((current) => Math.min(current + 1, results.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) => Math.max(current - 1, 0))
    } else if (event.key === 'Enter') {
      const option = results[activeIndex]
      if (option) onSelect(option.selection)
    }
  }

  // The button that does this disappears with the search: move to the list.
  const browseAll = () => {
    setQuery('')
    requestAnimationFrame(() => browseRef.current?.focus())
  }

  // Back where the category was opened from.
  const leaveCategory = (code: string) => {
    setLeft(code)
    setCategory(null)
    requestAnimationFrame(() => leftRef.current?.focus())
  }

  const popular = [
    ...offered.map(presetOption).filter((option) => option.popular),
    ...POPULAR_CATEGORIES.flatMap((code) => {
      const entry = index.byCode.get(code)
      if (!entry || index.offeredLeafCount(code) === 0) return []
      return [entryOption(entry)]
    }),
  ]

  return (
    <div>
      <div className="activity-picker__search">
        <label className="visually-hidden" htmlFor={`${listboxId}-input`}>
          Search activities
        </label>
        <LineIcon className="activity-picker__search-icon">
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </LineIcon>
        <input
          id={`${listboxId}-input`}
          ref={searchRef}
          type="search"
          role="combobox"
          aria-expanded={query.trim() !== ''}
          aria-controls={`${listboxId}-list`}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          autoComplete="off"
          // The shorter one fits a phone; its label says the same.
          placeholder={
            over ? 'Search for an activity, such as TV or cooking' : 'Search activities'
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveIndex(0)
            setCategory(null)
          }}
          onKeyDown={onSearchKeyDown}
        />
      </div>

      {query.trim() !== '' && results.length === 0 ? (
        /* What this box finds, what the site does not have, and the way on
           (review round 7: "No activities match “texas”." was all it said).
           The button is beside the listbox, which may only hold options. */
        <div className="activity-picker__no-match">
          <ul role="listbox" id={`${listboxId}-list`} aria-label="Matching activities">
            {/* A disabled option (not presentation) so the combobox's active
                descendant can announce the empty state to screen readers. */}
            <li
              role="option"
              aria-disabled="true"
              aria-selected={false}
              id={`${listboxId}-no-results`}
            >
              <b>No activity matches “{query.trim()}”.</b> This box finds activities, such as
              cooking, commute or gardening. Results are for the whole country; the site has
              none by state or city.
            </li>
          </ul>
          <button type="button" className="link-button" onClick={browseAll}>
            Browse all categories
          </button>
        </div>
      ) : query.trim() !== '' ? (
        /* WAI-ARIA combobox pattern: the list is a listbox driven by the
           search input via aria-activedescendant (oxlint prefers native
           <select>, which cannot express this searchable hierarchy). */
        <ul
          className="activity-picker__results"
          role="listbox"
          id={`${listboxId}-list`}
          aria-label="Matching activities"
        >
          {results.map((option, position) => (
            <li
              key={option.key}
              role="presentation"
              className={position === activeIndex ? 'is-active' : undefined}
            >
              <button
                type="button"
                role="option"
                id={optionId(option.key)}
                aria-selected={position === activeIndex}
                tabIndex={-1}
                onClick={() => onSelect(option.selection)}
              >
                <span>
                  {option.path.map((ancestor) => `${ancestor} › `).join('')}
                  <b>{option.name}</b>
                </span>
                {option.hint || option.popular ? (
                  <span className="field-hint">
                    {[option.popular ? 'Popular' : '', option.hint].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : category ? (
        <ActivityCategory
          category={category}
          index={index}
          isCurrent={(code) => isChosen({ include: [code] }, value)}
          onSelect={(entry) => onSelect({ include: [entry.code], label: entry.name })}
          onBack={() => leaveCategory(category.code)}
        />
      ) : (
        <>
          <ul className="popular-options" aria-label="Popular activities">
            {popular.map((option) => (
              <li key={option.key}>
                <button
                  type="button"
                  className="popular-option"
                  aria-current={isChosen(option.selection, value) ? 'true' : undefined}
                  onClick={() => onSelect(option.selection)}
                >
                  <ActivityIcon activity={option.selection} />
                  {option.name}
                </button>
              </li>
            ))}
          </ul>
          <h3 className="activity-picker__heading" ref={browseRef} tabIndex={-1}>
            All categories
          </h3>
          <ul className="activity-categories" aria-label="All categories">
            {index.topLevel.map((entry) => (
              <li key={entry.code}>
                <button
                  type="button"
                  className="activity-categories__button"
                  ref={entry.code === left ? leftRef : undefined}
                  onClick={() => setCategory(entry)}
                >
                  {activityName(entry.name)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
