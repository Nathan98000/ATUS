/**
 * The one page a chart is made and read on (review round 7): its controls in
 * a column, the chart beside them. Where there is no room for two columns
 * the chart comes first, under a line that says what it shows and leads to
 * the controls below it.
 *
 * Two addresses open it. `/explore` is where a chart is started: the
 * default chart, which the static snapshot holds. `/analysis/:operation?
 * spec=<encoded spec>` is one chart's shareable link, plus `&split=…&groups=…`
 * for a trend split into one line per group (one point-estimate trend
 * request per group; such links are not rewritten). `/explore?op=…&spec=…`,
 * the link to an earlier separate builder, opens as that chart's own.
 *
 * The URL alone reconstructs the analysis (decode → validate → run → render),
 * under the site's own weights and 95% confidence interval
 * (`withAnalysisSettings`): a link written with other settings is rewritten
 * to them before it runs. A trend draws no interval, so it is asked for
 * without one (`trendRequest`). After a successful estimate/trend run the URL is
 * rewritten (replace, no
 * history entry) to encode the API's canonical spec, so equivalent requests
 * share one canonical link — mirroring how the backend itself identifies
 * analyses. The already-fetched result is seeded into the query cache under
 * the canonical key, so the rewrite never refetches.
 */
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Link,
  NavigationType,
  useLocation,
  useMatch,
  useNavigate,
  useNavigationType,
  useSearchParams,
} from 'react-router'

import { prewake } from '../api/prewake'
import {
  analysisQueryKey,
  refetchFailed,
  useAnalyses,
  useAnalysis,
  useActivities,
  useActivityPresets,
  useMeta,
  usePopulationMetadata,
  useVersionTag,
} from '../api/queries'
import { useServiceWaking } from '../api/serviceStatus'
import type {
  AnalysisRequest,
  AnalysisResponse,
  CompareRequest,
  CompareResponse,
  EstimateResponse,
  Operation,
  PopulationRequest,
  TrendResponse,
} from '../api/types'
import { isOperation } from '../api/types'
import { ErrorPanel } from '../components/ErrorPanel'
import { LoadingPanel } from '../components/LoadingPanel'
import { ServiceInterruption } from '../components/ServiceInterruption'
import { PAGE_HEADING, useRetryFocus } from '../components/useRetryFocus'
import { useNarrowScreen, useStackedControls } from '../components/useScreen'
import {
  activityLabelFromSpec,
  activityName,
  analysisTitle,
  definitionNote,
  resultHeading,
  sharedPopulationPhrase,
} from '../domain/describe'
import type { ChartHistoryState } from '../domain/historyState'
import { isFullPageError } from '../domain/presentError'
import {
  CUT_OFF,
  InvalidShareLinkError,
  analysisPath,
  decodeSpec,
  encodeSpec,
  parseSplit,
} from '../domain/urlSpec'
import {
  choiceDimensions,
  resolveSplit,
  seriesSpec,
} from '../features/population/compareGroups'
import { formatYears } from '../utils/format'
import { CompareView } from '../features/results/CompareView'
import { EstimateView } from '../features/results/EstimateView'
import { ShareButton } from '../features/results/ShareButton'
import { SplitTrendView, TrendView, type SplitSeries } from '../features/results/TrendView'
import { ActivityContents } from '../features/activities/ActivityContents'
import { ChartBar } from '../features/builder/ChartBar'
import { CONTROLS_HEADING_ID, ControlsPanel } from '../features/builder/ControlsPanel'
import type { DrawnChart } from '../features/builder/drawnChart'
import {
  defaultBuilderState,
  toRequest,
  trendRequest,
  withAnalysisSettings,
} from '../features/builder/state'
import { needsPartial2020, partial2020Spec } from '../features/results/partial2020'
import { combineYearsLink } from '../features/results/combineYears'
import { coverageNotes } from '../features/results/coverage'
import { participantsLink } from '../features/results/participantsLink'
import { SITE_NAME } from '../domain/siteName'

interface ParsedChart extends DrawnChart {
  /** Whether the address is written otherwise than the chart's own link. */
  rewritten: boolean
  /** Whether it had other settings than the site's (review round 6: say so). */
  resettled: boolean
}

type ParsedLink =
  | ParsedChart
  | { invalid: string }
  /** `/explore`: the default chart, with a note when its link could not be read. */
  | { start: true; note: string | null }

/** Shown when /explore?op=…&spec=… cannot be read (review round 2). */
const UNUSABLE_PREFILL_NOTE =
  "The chart in this link could not be opened, so this is the site's first chart instead."

/** Reads a chart from a link; throws `InvalidShareLinkError` for one it cannot. */
function readChart(operation: Operation, params: URLSearchParams): ParsedChart {
  const encoded = params.get('spec')
  if (!encoded) throw new InvalidShareLinkError(CUT_OFF)
  const decoded = decodeSpec(encoded, operation)
  const spec = withAnalysisSettings(operation, decoded)
  return {
    operation,
    spec,
    split: parseSplit(params, operation),
    rewritten: encodeSpec(spec) !== encoded,
    // Only the settings: a link whose keys are in another order is
    // rewritten too, but runs as written.
    resettled: encodeSpec(spec) !== encodeSpec(decoded),
  }
}

function parseLink(operation: string | undefined, params: URLSearchParams): ParsedLink {
  if (operation === undefined) {
    if (!params.has('spec')) return { start: true, note: null }
    const asked = params.get('op') ?? undefined
    try {
      if (isOperation(asked)) return { ...readChart(asked, params), rewritten: true }
    } catch {
      // Never silently: the visitor followed a link to a particular chart.
    }
    return { start: true, note: UNUSABLE_PREFILL_NOTE }
  }
  if (!isOperation(operation)) {
    return { invalid: 'It points to a kind of chart this site does not make.' }
  }
  try {
    return readChart(operation, params)
  } catch (error) {
    return {
      invalid:
        error instanceof InvalidShareLinkError
          ? error.message
          : 'It is not valid, or no longer supported.',
    }
  }
}

/** The chart `/explore` opens on, once the site knows which years there are. */
function startingChart(years: readonly number[]): DrawnChart {
  const state = defaultBuilderState(years)
  return { operation: state.operation, spec: toRequest(state, years), split: null }
}

export function ChartPage() {
  // Both addresses render this one component, so the controls stay as they
  // are when "Update chart" goes from `/explore` to a chart's own link.
  const operation = useMatch('/analysis/:operation')?.params.operation
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const meta = useMeta()
  const years = meta.data?.data.years

  const parsed = useMemo(() => parseLink(operation, searchParams), [operation, searchParams])
  const chart = useMemo(() => {
    if ('invalid' in parsed) return null
    if ('start' in parsed) return years === undefined ? null : startingChart(years)
    return parsed
  }, [parsed, years])

  // The link shows what runs: one written with other settings is rewritten,
  // and the page says so (review round 6).
  useEffect(() => {
    if (!('rewritten' in parsed) || !parsed.rewritten) return
    navigate(analysisPath(parsed.operation, parsed.spec, parsed.split), {
      replace: true,
      state: { resettled: parsed.resettled } satisfies ChartHistoryState,
    })
  }, [parsed, navigate])

  if ('invalid' in parsed) {
    return <InvalidLink message={parsed.invalid} />
  }
  return (
    <Workspace
      chart={chart}
      start={'start' in parsed}
      startNote={'start' in parsed ? parsed.note : null}
    />
  )
}

/**
 * A link that opens no chart: a calm card, not an alarm (review round 6),
 * with the two ways on.
 */
function InvalidLink({ message }: { message: string }) {
  return (
    <div className="card notice-page" role="alert">
      <h1 tabIndex={-1}>This link doesn't open a chart</h1>
      <p>{message}</p>
      <p className="notice-page__actions">
        <Link className="btn btn--primary" to="/explore">
          Make a chart
        </Link>
        <Link className="btn" to="/">
          Home
        </Link>
      </p>
    </div>
  )
}

const LOADING_MESSAGES: Record<Operation, string> = {
  estimate: 'Working out the number…',
  trend: 'Working out the trend…',
  compare: 'Comparing the two groups…',
}
/** What a result's card is called, for screen readers. */
const RESULT_REGIONS: Record<Operation, string> = {
  estimate: 'Estimate',
  trend: 'Trend',
  compare: 'Group estimates',
}
const SPLIT_LOADING_MESSAGE = 'Working out a line for each group…'
const UNKNOWN_SPLIT = 'It splits the trend into groups that this data release does not offer.'

/** Before /meta arrives no analysis has been sent, so nothing is "calculating" yet (audit F11). */
const PREPARING_MESSAGE = 'Getting the chart ready…'
const WAKING_LOADING_MESSAGE = 'Waiting for the analysis service to wake up…'

/** What the page describes until /meta says which years the first chart covers. */
const NO_YEARS_YET = startingChart([])

function Workspace({
  chart,
  start,
  startNote,
}: {
  /** Null on `/explore` until /meta answers. */
  chart: DrawnChart | null
  /** Whether this is `/explore`, where a chart is started. */
  start: boolean
  startNote: string | null
}) {
  const { operation, spec, split } = chart ?? NO_YEARS_YET
  const meta = useMeta()
  const versions = useVersionTag()
  const location = useLocation()
  const navigationType = useNavigationType()
  const history = location.state as ChartHistoryState | null
  const resettled = history?.resettled === true
  const presets = useActivityPresets()
  const populationMetadata = usePopulationMetadata()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // A split trend runs one trend per group instead of the spec itself.
  const resolved =
    split !== null && populationMetadata.data !== undefined
      ? resolveSplit(populationMetadata.data.dimensions, split)
      : null
  const single = useAnalysis(
    operation,
    chart === null || split !== null ? null : asRequested(operation, spec),
  )
  const seriesSpecs = resolved
    ? resolved.options.map((option) => seriesSpec(spec, resolved, option))
    : []
  const seriesQueries = useAnalyses('trend', seriesSpecs)
  // A trend through 2020 also asks for 2020's partial-year estimate, one per
  // line, once the trend has answered: built from the trend's canonical spec
  // (the same before and after the link is rewritten to it) with the preset's
  // name, so it matches the snapshot's prewarmed estimate for a preset.
  const wantsPartial = operation === 'trend' && needsPartial2020(spec)
  const trendResults =
    split === null
      ? [single.data?.data as TrendResponse | undefined]
      : seriesQueries.map((entry) => entry.data?.data)
  const partialSpecs =
    wantsPartial &&
    meta.data !== undefined &&
    (presets.data !== undefined || presets.isError) &&
    trendResults.every((trend) => trend !== undefined)
      ? trendResults.map((trend) =>
          partial2020Spec(
            (trend as TrendResponse).spec as AnalysisRequest,
            meta.data?.data.years ?? [],
            presets.data?.presets ?? [],
          ),
        )
      : []
  const partialQueries = useAnalyses('estimate', partialSpecs)
  const partialPending =
    wantsPartial &&
    (partialSpecs.length === 0 || partialQueries.some((entry) => entry.isPending))
  const query = useCombinedQuery(single, split === null ? null : seriesQueries, partialPending)
  const splitUnusable =
    split !== null && populationMetadata.data !== undefined && resolved === null
  const waking = useServiceWaking()
  // "Try again" keeps focus on the page (the panel holding the button unmounts).
  const retry = useRetryFocus(
    meta.isFetching || query.isFetching || populationMetadata.isFetching,
  )

  const presetLabels = useMemo(() => {
    const map = new Map<string, string>()
    for (const preset of presets.data?.presets ?? []) map.set(preset.name, preset.label)
    return map
  }, [presets.data])
  // The survey's own activity names, against which a link's label is read
  // (definitionNote, R14). From the static snapshot, like all metadata.
  const activities = useActivities()
  const surveyNames = useMemo(
    () =>
      activities.data
        ? new Map(activities.data.activities.map((entry) => [entry.code, entry.name]))
        : undefined,
    [activities.data],
  )
  const note = definitionNote(operation, spec, presets.data?.presets, surveyNames)

  const result: AnalysisResponse | undefined = query.data?.data ?? query.series?.[0]
  const activity =
    result === undefined
      ? null
      : operation === 'compare'
        ? (result as CompareResponse).group_a.activity
        : (result as EstimateResponse | TrendResponse).activity
  const activityLabel = activity?.label ?? activityLabelFromSpec(spec, presetLabels)
  const coverage =
    activity === null
      ? []
      : coverageNotes({
          operation,
          spec,
          activity,
          splitBy: split?.by,
        })

  const splitPhrase = resolved ? `by ${resolved.choice.label.toLowerCase()}` : null
  // More groups than the page's title names: it says what they differ in
  // (review round 7: "4 groups" said nothing).
  const splitUnnamed = resolved !== null && resolved.options.length > 3
  // The filters every group of a split trend shares.
  const sharedBySplit = { ...spec.population } as Record<string, unknown>
  if (resolved !== null) {
    for (const name of choiceDimensions(resolved.choice.by)) delete sharedBySplit[name]
  }
  // The heading names a comparison's shared filters: they restrict both
  // groups and must be named with the result, not only inside its collapsed
  // panels (review round 3).
  const heading = resultHeading(
    operation,
    spec,
    activityLabel,
    resolved === null
      ? null
      : {
          by: resolved.choice.by,
          label: resolved.choice.label,
          shared: sharedBySplit as PopulationRequest,
        },
  )

  // A split trend's title names its groups, up to three.
  const chartTitle =
    resolved !== null
      ? [
          activityName(activityLabel),
          splitUnnamed
            ? `By ${resolved.choice.label.toLowerCase()}`
            : resolved.options.map((option) => option.label).join(', '),
          sharedPopulationPhrase({ ...spec, population: sharedBySplit })?.replaceAll(
            ' · ',
            ' — ',
          ),
          formatYears(spec.years),
          ...(splitUnnamed ? [] : [splitPhrase]),
        ]
          .filter((part) => part != null)
          .join(' — ')
      : analysisTitle(operation, spec, activityLabel)
  const title = start ? 'Make a chart' : chartTitle

  useEffect(() => {
    document.title = `${title} · ${SITE_NAME}`
    return () => {
      document.title = SITE_NAME
    }
  }, [title])

  // Starting a chart signals intent to run a new analysis: let a sleeping
  // API host start waking while the visitor chooses (the controls do the same
  // on a first change).
  useEffect(() => {
    if (start) void prewake()
  }, [start])

  // Canonicalize the URL from the API's own canonical spec (estimate/trend;
  // a split trend's link names its groups and stays as written, and so does
  // `/explore`, which is no one chart's link).
  useEffect(() => {
    if (start || !result || operation === 'compare' || split !== null || versions === null) {
      return
    }
    const canonical = withAnalysisSettings(
      operation,
      (result as EstimateResponse | TrendResponse).spec as AnalysisRequest,
    )
    const canonicalEncoded = encodeSpec(canonical)
    if (canonicalEncoded === encodeSpec(spec)) return
    queryClient.setQueryData(
      analysisQueryKey(operation, asRequested(operation, canonical), versions),
      query.data,
    )
    navigate(`/analysis/${operation}?spec=${canonicalEncoded}`, {
      replace: true,
      state: location.state,
    })
  }, [
    start,
    result,
    operation,
    spec,
    split,
    versions,
    navigate,
    query.data,
    queryClient,
    location.state,
  ])

  // Another chart opened by a link, Back or Forward sets the controls to it.
  // Not one the controls themselves asked for, nor the same chart under its
  // rewritten link: what the visitor chose since stays as it is.
  const [opened, setOpened] = useState({ entry: location.key, count: 0 })
  if (opened.entry !== location.key) {
    const sameControls =
      navigationType === NavigationType.Replace ||
      (navigationType === NavigationType.Push && history?.updated !== undefined)
    setOpened({
      entry: location.key,
      count: sameControls ? opened.count : opened.count + 1,
    })
  }

  // Below the chart, "Update chart" is a screen or more from what it changed:
  // go up to it. The page's shell then puts the focus on the chart's heading.
  const stacked = useStackedControls()
  const updatedBelow =
    navigationType === NavigationType.Push && history?.updated === 'below' ? location.key : null
  useEffect(() => {
    if (updatedBelow !== null) showTop()
  }, [updatedBelow])

  const updateChart = (next: DrawnChart) => {
    // A chart of its own needs its own link; the one on screen has it already.
    if (next === chart && !start) {
      if (stacked) {
        showTop()
        document.querySelector<HTMLElement>(PAGE_HEADING)?.focus()
      }
      return
    }
    navigate(analysisPath(next.operation, next.spec, next.split), {
      state: { updated: stacked ? 'below' : 'beside' } satisfies ChartHistoryState,
    })
  }
  const goToControls = () => {
    const controls = document.getElementById(CONTROLS_HEADING_ID)
    controls?.focus({ preventScroll: true })
    controls?.closest('section')?.scrollIntoView?.({ block: 'start' })
  }

  const trendPath =
    operation === 'estimate' && meta.data && trendShortcut(spec)
      ? analysisPath(
          'trend',
          withAnalysisSettings('trend', { ...spec, years: meta.data.data.years }),
        )
      : null
  const allYears = meta.data ? formatYears(meta.data.data.years) : ''
  // Only a /meta failure with nothing loaded blocks the page; a failed
  // background refetch never hides a displayed result (audit F26).
  const metaFailed =
    (meta.data === undefined && meta.isError) ||
    (split !== null && populationMetadata.data === undefined && populationMetadata.isError)
  const metaError = meta.isError ? meta.error : populationMetadata.error
  const blockingError = metaFailed ? metaError : query.isError ? query.error : null
  // What the page announces while it loads: the site-wide notice already
  // announces the waking state, so the persistent live region below keeps
  // the operation's own message and only the visible text says "waking".
  const announcedLoadingMessage =
    meta.data === undefined
      ? PREPARING_MESSAGE
      : split !== null
        ? SPLIT_LOADING_MESSAGE
        : LOADING_MESSAGES[operation]
  const loadingMessage =
    meta.data !== undefined && waking ? WAKING_LOADING_MESSAGE : announcedLoadingMessage

  const retryMeta = () => retry(() => refetchFailed(meta, populationMetadata))
  const narrow = useNarrowScreen()

  if (splitUnusable) return <InvalidLink message={UNKNOWN_SPLIT} />
  // A paused quota or an incompatible API replaces the whole page.
  if (blockingError !== null && isFullPageError(blockingError)) {
    return (
      <ServiceInterruption
        error={blockingError}
        onRetry={metaFailed ? retryMeta : () => retry(() => query.refetch())}
      />
    )
  }

  const trendAnswered = trendPath !== null && query.data !== undefined && !query.isError
  // On a phone the buttons follow the chart, so the answer comes first
  // (review round 7), and lead with the next question, every year (review
  // round 6); on a wide screen they are at the card's top right.
  const actions = (
    <div className="analysis-actions">
      {narrow && trendAnswered ? (
        <Link className="btn analysis-actions__next" to={trendPath}>
          See every year, {allYears}
        </Link>
      ) : null}
      <ActivityContents
        // Closed by Back, but not by the page's own rewrite of a link.
        key={opened.count}
        activity={spec.activity}
        name={activityName(activityLabel)}
      />
      <ShareButton path={start ? analysisPath(operation, spec, split) : undefined} />
      {!narrow && trendPath !== null ? (
        <Link className="btn btn--small" to={trendPath}>
          View {allYears} trend
        </Link>
      ) : null}
    </div>
  )

  let region = 'Loading'
  let body: ReactNode = null
  if (metaFailed) {
    // The analysis query is version-keyed on /meta and stays disabled
    // while it has no version tag — a failing /meta must surface here,
    // or a cold deep link would show the loading state forever.
    region = 'Problem'
    body = <ErrorPanel error={metaError} onRetry={retryMeta} />
  } else if (meta.data === undefined || query.isPending) {
    // Not a live region itself: the persistent one below announces each
    // state once (a second region with the same text is read twice).
    body = (
      <LoadingPanel
        announce={false}
        message={loadingMessage}
        hint={
          meta.data !== undefined && !waking
            ? 'The first time can take up to a minute; after that it is nearly instant.'
            : undefined
        }
      />
    )
  } else if (query.isError) {
    region = 'Problem'
    body = (
      <ErrorPanel
        error={query.error}
        onRetry={() => retry(() => query.refetch())}
        onAdjust={goToControls}
      />
    )
  } else if (query.series !== undefined && resolved) {
    region = 'Trend by group'
    body = (
      <SplitTrendView
        series={resolved.options.map((option, index): SplitSeries => ({
          label: option.label,
          result: query.series?.[index] as TrendResponse,
          partial2020: partialQueries[index]?.data?.data,
        }))}
        legendTitle={resolved.choice.label}
        note={note}
        coverage={coverage}
      />
    )
  } else if (query.data !== undefined) {
    region = RESULT_REGIONS[operation]
    body = (
      <ResultBody
        operation={operation}
        spec={spec}
        result={query.data.data}
        partial2020={partialQueries[0]?.data?.data}
        note={note}
        coverage={coverage}
        combine={combineYearsLink(operation, spec, meta.data.data.years)}
      />
    )
  }

  // One card from loading to answer, so its heading keeps the focus it was
  // given and nothing jumps when the chart arrives (review round 4: it loads
  // at a chart's height). The heading is in it (review round 7: a picture of
  // the card did not say whom it covers), and is the chart's whole title: what
  // it shows, not what it found (the owner's choice). It is the page's own
  // heading, but for the page where a chart is started, which has one of its
  // own.
  const Topic = start ? 'h2' : 'h1'
  // The years come last, and stay on one line.
  const yearsAt = heading.details.lastIndexOf(' · ') + 3
  const card = (
    <section
      className={`card result-card${region === 'Loading' ? ' result-card--loading' : ''}`}
      aria-label={region}
    >
      <header className="analysis-header">
        <div className="analysis-header__topic">
          <Topic tabIndex={-1}>{heading.title}</Topic>
          <p className="analysis-header__details">
            {/* A line may end with a dot, never begin with one. */}
            {heading.details.slice(0, yearsAt).replaceAll(' · ', '\u00a0· ')}
            <span className="analysis-header__years">{heading.details.slice(yearsAt)}</span>
          </p>
        </div>
        {narrow || chart === null ? null : actions}
      </header>
      {body}
    </section>
  )

  const answer = (
    <div key="chart" className="workspace__chart">
      {startNote !== null ? <p className="info-note">{startNote}</p> : null}
      {resettled ? (
        <p className="workspace__note" data-testid="resettled-note">
          This link was made with older settings. It now uses the site's current ones, so its
          numbers may differ slightly from when it was shared.
        </p>
      ) : null}
      {card}
      {narrow && chart !== null ? actions : null}
      {/* Persistent live region: reliably announces the start and end of a
          potentially ~10 s computation (content mounted with its text
          already present is often not announced by screen readers). A chart
          updated beside its controls, where the focus stays, is named too:
          one that is ready at once would otherwise change nothing here. */}
      <p className="visually-hidden" aria-live="polite">
        {metaFailed || query.isError
          ? 'The chart could not be drawn.'
          : meta.data === undefined || query.isPending
            ? announcedLoadingMessage
            : history?.updated === 'beside'
              ? `Chart ready: ${heading.title}. ${heading.details}`
              : 'Chart ready.'}
      </p>
    </div>
  )
  const controls = (
    <ControlsPanel
      key="controls"
      heading={
        start && !stacked
          ? { level: 'h1', text: 'Make a chart' }
          : { level: 'h2', text: 'Change this chart' }
      }
      drawn={chart}
      opened={opened.count}
      onRetry={
        metaFailed
          ? null
          : () =>
              retry(() => refetchFailed(meta, populationMetadata), `#${CONTROLS_HEADING_ID}`)
      }
      onUpdate={updateChart}
    />
  )

  return (
    <div className="chart-page">
      {start && stacked ? <h1 tabIndex={-1}>Make a chart</h1> : null}
      {stacked && !metaFailed ? (
        <ChartBar
          operation={operation}
          spec={spec}
          split={resolved}
          shared={
            operation === 'compare' || resolved !== null
              ? sharedPopulationPhrase({
                  ...spec,
                  population: sharedBySplit as PopulationRequest,
                })
              : null
          }
          activityLabel={activityLabel}
          onChange={goToControls}
        />
      ) : null}
      {/* In the order they are seen, so they read and tab in it too; keyed,
          so a page that changes width keeps what the controls hold. */}
      <div className="workspace">{stacked ? [answer, controls] : [controls, answer]}</div>
    </div>
  )
}

/** What the page asks the API for: a trend without the interval it does not draw. */
function asRequested(operation: Operation, spec: AnalysisRequest): AnalysisRequest {
  return operation === 'trend' ? trendRequest(spec) : spec
}

/** Brings the top of the page's own content into view. */
function showTop() {
  document.getElementById('main')?.scrollIntoView?.({ block: 'start' })
}
/**
 * Whether an estimate offers its full-period trend: under the multi-year
 * weights, or a 2020 estimate under the pandemic weights (the site's
 * weights for 2020), whose trend shows 2020 as its partial-year point.
 * Other pandemic-weight estimates (2019 and 2020 combined, or a diary-date
 * window) have no full-period counterpart.
 */
function trendShortcut(spec: AnalysisRequest): boolean {
  if (spec.weights !== 'pandemic') return true
  const population = spec.population ?? {}
  return (
    spec.years.length === 1 &&
    spec.years[0] === 2020 &&
    population.diary_date_min == null &&
    population.diary_date_max == null
  )
}

function ResultBody({
  operation,
  spec,
  result,
  partial2020,
  note,
  coverage,
  combine,
}: {
  operation: Operation
  spec: AnalysisRequest
  result: AnalysisResponse
  partial2020?: EstimateResponse
  note: string | null
  coverage: readonly string[]
  combine: ReturnType<typeof combineYearsLink>
}) {
  if (operation === 'estimate') {
    const estimate = result as EstimateResponse
    return (
      <EstimateView
        result={estimate}
        note={note}
        coverage={coverage}
        combine={combine}
        participantsPath={participantsLink(spec, estimate)}
      />
    )
  }
  if (operation === 'trend') {
    return (
      <TrendView
        result={result as TrendResponse}
        partial2020={partial2020}
        note={note}
        coverage={coverage}
      />
    )
  }
  return (
    <CompareView
      result={result as CompareResponse}
      spec={spec as CompareRequest}
      note={note}
      coverage={coverage}
      combine={combine}
    />
  )
}

/**
 * One analysis, or a split trend's analyses as one: pending while any is,
 * failed (with the first failure) when any failed, and "Try again" refetches
 * every failed one. `series` holds the split's results, in group order.
 * `partialPending`: a trend's 2020 partial-year estimates are still on their
 * way — the chart waits for them (their failure only leaves 2020 a gap).
 */
function useCombinedQuery(
  single: ReturnType<typeof useAnalysis>,
  many: ReturnType<typeof useAnalyses<'trend'>> | null,
  partialPending: boolean,
) {
  if (many === null) {
    return {
      isPending: single.isPending || (partialPending && !single.isError),
      isFetching: single.isFetching,
      isError: single.isError,
      error: single.error,
      refetch: single.refetch,
      data: single.data,
      series: undefined,
    }
  }
  const failed = many.find((entry) => entry.isError)
  const done = many.length > 0 && many.every((entry) => entry.data !== undefined)
  return {
    isPending: (!done || partialPending) && failed === undefined,
    isFetching: many.some((entry) => entry.isFetching),
    isError: failed !== undefined,
    error: failed?.error ?? null,
    refetch: () => {
      refetchFailed(...many)
      return Promise.resolve()
    },
    data: undefined,
    series: done ? many.map((entry) => entry.data?.data as TrendResponse) : undefined,
  }
}
