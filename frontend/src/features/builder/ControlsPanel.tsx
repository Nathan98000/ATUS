/**
 * The controls of the chart beside them (review round 7: every follow-up
 * question meant leaving the chart for a page of its own). They hold a
 * working copy: nothing is sent until "Update chart", because a chart nobody
 * has asked for before takes several seconds to work out and counts toward
 * the service's daily limits.
 *
 * Opening another chart — a link, Back or Forward — sets the controls to it
 * (`opened` changes); the page rewriting the chart's own link does not, and
 * neither does a failed background refetch, so edits are never lost (audit
 * F26).
 */
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

import { prewake } from '../../api/prewake'
import { useActivityPresets, useMeta, usePopulationMetadata } from '../../api/queries'
import type { MetaResponse, Operation, PopulationDimension } from '../../api/types'
import { LoadingPanel } from '../../components/LoadingPanel'
import { presentError } from '../../domain/presentError'
import { ActivityPicker } from '../activities/ActivityPicker'
import { CompareGroupsPicker } from '../population/CompareGroupsPicker'
import { PopulationFields } from '../population/PopulationFields'
import { SplitPicker } from '../population/SplitPicker'
import { choiceDimensions } from '../population/compareGroups'
import { MeasureSelector, YearSelector } from './BuilderControls'
import { asksForAnother, chartFor, controlsFor, type DrawnChart } from './drawnChart'
import { validateBuilder, type BuilderState } from './state'

/** Over time first: the site's charts open on a trend (review round 4). */
const OPERATIONS: { value: Operation; label: string }[] = [
  { value: 'trend', label: 'Over time' },
  { value: 'estimate', label: 'One number' },
  { value: 'compare', label: 'Two groups' },
]

/** The controls' own heading: where "Change this chart" leads. */
export const CONTROLS_HEADING_ID = 'chart-controls'

interface ControlsPanelProps {
  /** The page's own heading ("Make a chart"), or the title of these controls. */
  heading: { level: 'h1' | 'h2'; text: string }
  /** The chart on screen; null until the site knows which years there are. */
  drawn: DrawnChart | null
  /** Changes when another chart is opened: the controls start again from it. */
  opened: number
  /** Null while the chart's own card says what failed and offers to try again. */
  onRetry: (() => void) | null
  onUpdate: (chart: DrawnChart) => void
}

export function ControlsPanel({
  heading: { level: Heading, text },
  drawn,
  opened,
  onRetry,
  onUpdate,
}: ControlsPanelProps) {
  const meta = useMeta()
  const populationMetadata = usePopulationMetadata()

  let content: ReactNode
  if (meta.data !== undefined && populationMetadata.data !== undefined && drawn !== null) {
    content = (
      <Controls
        key={opened}
        drawn={drawn}
        meta={meta.data}
        dimensions={populationMetadata.data.dimensions}
        onUpdate={onUpdate}
      />
    )
  } else if (
    (meta.data === undefined && meta.isError) ||
    (populationMetadata.data === undefined && populationMetadata.isError)
  ) {
    content = (
      <div className="controls__problem">
        <p>
          The controls could not be loaded.
          {onRetry !== null && populationMetadata.isError
            ? ` ${presentError(populationMetadata.error).message}`
            : ''}
        </p>
        {onRetry !== null ? (
          <button type="button" className="btn btn--small" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    )
  } else {
    // The page's own live region says what is loading.
    content = <LoadingPanel announce={false} message="Loading the controls…" />
  }

  return (
    <section className="card controls" aria-labelledby={CONTROLS_HEADING_ID}>
      <Heading id={CONTROLS_HEADING_ID} className="controls__heading" tabIndex={-1}>
        {text}
      </Heading>
      {content}
    </section>
  )
}

function Controls({
  drawn,
  meta,
  dimensions,
  onUpdate,
}: {
  drawn: DrawnChart
  meta: MetaResponse
  dimensions: readonly PopulationDimension[]
  onUpdate: (chart: DrawnChart) => void
}) {
  const kindId = useId()
  const availableYears = meta.data.years
  const presets = useActivityPresets()
  const presetList = useMemo(() => presets.data?.presets ?? [], [presets.data])

  const [state, setState] = useState<BuilderState>(() =>
    controlsFor(drawn, availableYears, dimensions),
  )
  const [failedUpdates, setFailedUpdates] = useState(0)
  const [upToDate, setUpToDate] = useState(false)
  const errorSummaryRef = useRef<HTMLDivElement>(null)

  // Focus the validation summary AFTER it renders (it does not exist at the
  // moment a failed update is registered).
  useEffect(() => {
    if (failedUpdates > 0) errorSummaryRef.current?.focus()
  }, [failedUpdates])

  const update = (partial: Partial<BuilderState>) => {
    // A first change signals intent to run a new analysis: let a sleeping
    // API host start waking while the visitor chooses.
    void prewake()
    setUpToDate(false)
    setState((current) => ({ ...current, ...partial }))
  }

  const validation = useMemo(
    () => validateBuilder(state, availableYears),
    [state, availableYears],
  )
  const attempted = failedUpdates > 0
  const shownErrors = attempted ? validation.errors : {}
  const changed = asksForAnother(state, drawn, availableYears, dimensions, presetList)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!validation.valid) {
      setFailedUpdates((count) => count + 1)
      return
    }
    setFailedUpdates(0)
    setUpToDate(!changed)
    onUpdate(changed ? chartFor(state, availableYears, presetList) : drawn)
  }

  const chooseOperation = (operation: Operation) => {
    if (operation === 'compare' && state.compareBy !== 'custom') {
      // A filter carried over from an estimate on the compared dimension
      // ("Women") would contradict the groups ("Men vs Women").
      const population = { ...state.population } as Record<string, unknown>
      for (const name of choiceDimensions(state.compareBy)) delete population[name]
      update({ operation, population })
      return
    }
    update({ operation })
  }

  const splitDimensions =
    state.operation === 'trend' && state.splitBy !== null ? choiceDimensions(state.splitBy) : []

  return (
    <form className="controls__form" noValidate onSubmit={submit}>
      <fieldset className="controls__kind">
        <legend className="visually-hidden">Kind of chart</legend>
        <div className="segments">
          {OPERATIONS.map((option) => (
            <label key={option.value} className="segment">
              <input
                type="radio"
                name={kindId}
                checked={state.operation === option.value}
                onChange={() => chooseOperation(option.value)}
              />
              <span className="segment__label">{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {state.prefillNote ? <p className="info-note">{state.prefillNote}</p> : null}

      <ActivityPicker
        value={state.activity}
        onChange={(activity) => update({ activity })}
        error={shownErrors.activity}
      />

      {state.operation === 'compare' ? (
        <CompareGroupsPicker
          state={state}
          dimensions={dimensions}
          errors={shownErrors}
          onChange={update}
        />
      ) : (
        <fieldset>
          <legend>Who</legend>
          <PopulationFields
            dimensions={dimensions.filter(
              (dimension) => !splitDimensions.includes(dimension.name),
            )}
            value={state.population}
            onChange={(population) => update({ population })}
            ageError={shownErrors.age}
          />
        </fieldset>
      )}

      {state.operation === 'trend' ? (
        <SplitPicker
          state={state}
          dimensions={dimensions}
          error={shownErrors.groups}
          onChange={update}
        />
      ) : null}

      <MeasureSelector
        measures={meta.capabilities.measures}
        value={state.measure}
        onChange={(measure) => update({ measure })}
      />

      <YearSelector
        state={state}
        availableYears={availableYears}
        error={shownErrors.years}
        onChange={update}
      />

      {attempted && !validation.valid ? (
        <div
          ref={errorSummaryRef}
          tabIndex={-1}
          className="error-banner controls__errors"
          role="alert"
        >
          <b>Before updating the chart:</b> {Object.values(validation.errors).join(' ')}
        </div>
      ) : null}

      <div className="controls__update">
        <button type="submit" className="btn btn--primary">
          Update chart
        </button>
        {/* Takes its line even when empty, so the button never moves. */}
        <output className="field-hint">
          {changed
            ? "The chart doesn't show this yet."
            : upToDate
              ? 'The chart already shows this.'
              : ''}
        </output>
      </div>
    </form>
  )
}
