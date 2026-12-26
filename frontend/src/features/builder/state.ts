/**
 * Analysis-builder state: the UI's working copy of an analysis before it is
 * committed to a URL and run. Converts losslessly to and from the API's
 * request specs (`toRequest` / `fromRequest`), so shared links can be opened
 * back into the builder for editing.
 */
import type {
  ActivitySelection,
  AnalysisRequest,
  CompareRequest,
  EstimateRequest,
  Operation,
  PopulationRequest,
} from '../../api/types'
import type { CompareBy } from '../population/compareGroups.ts'

export type Measure = NonNullable<EstimateRequest['measure']>
export type WeightScheme = NonNullable<EstimateRequest['weights']>

/**
 * Statistics this UI knows how to request and display. Intersected with the
 * capabilities reported by GET /meta — a measure the server stops reporting
 * disappears from the UI, and a future server-side measure is ignored until
 * the UI (and its generated types) learn it.
 */
export const KNOWN_MEASURES = [
  'average_minutes_per_day',
  'participation_rate',
  'average_minutes_per_participant',
  'participants_per_day',
] as const satisfies readonly Measure[]

export type YearsMode = 'single' | 'pooled'

export interface BuilderState {
  operation: Operation
  activity: ActivitySelection
  /** One-time note when a prefilled shared analysis could not be represented exactly. */
  prefillNote?: string
  measure: Measure
  /** estimate/compare: one year or a pooled set. */
  yearsMode: YearsMode
  singleYear: number | null
  pooledYears: number[]
  /** trend: inclusive year range. */
  trendFrom: number | null
  trendTo: number | null
  population: PopulationRequest
  /**
   * compare: how the builder shows the two groups — one dimension two
   * groups differ in ("Compare by", e.g. 'sex'), or 'custom' editors. The
   * groups and their names below are what is sent either way.
   */
  compareBy: CompareBy
  /**
   * trend: one line per group of this dimension (null: one line for
   * everyone), showing the groups with these keys (compareGroups.ts).
   */
  splitBy: Exclude<CompareBy, 'custom'> | null
  splitGroups: string[]
  groupA: PopulationRequest
  groupB: PopulationRequest
  labelA: string
  labelB: string
}

export function defaultBuilderState(availableYears: readonly number[]): BuilderState {
  const latestYear = availableYears.length > 0 ? Math.max(...availableYears) : null
  const earliestYear = availableYears.length > 0 ? Math.min(...availableYears) : null
  return {
    // A trend, like the earlier Shiny app: the richest chart, and prewarmed
    // for every preset (review round 4).
    operation: 'trend',
    activity: { preset: 'sleep' },
    measure: 'average_minutes_per_day',
    yearsMode: 'single',
    singleYear: latestYear,
    pooledYears: [],
    trendFrom: earliestYear,
    trendTo: latestYear,
    population: {},
    // A new comparison starts as men vs women (see compareGroups.ts).
    compareBy: 'sex',
    splitBy: null,
    splitGroups: [],
    groupA: { sex: 'male' },
    groupB: { sex: 'female' },
    labelA: 'Men',
    labelB: 'Women',
  }
}

/** Drops unset (null/undefined) population fields so specs stay minimal. */
export function prunePopulation(population: PopulationRequest): PopulationRequest {
  const pruned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(population)) {
    if (value !== null && value !== undefined) pruned[key] = value
  }
  return pruned as PopulationRequest
}

export function selectedYears(
  state: BuilderState,
  availableYears: readonly number[],
): number[] {
  if (state.operation === 'trend') {
    if (state.trendFrom === null || state.trendTo === null) return []
    return availableYears.filter(
      (year) => year >= (state.trendFrom as number) && year <= (state.trendTo as number),
    )
  }
  if (state.yearsMode === 'single') {
    return state.singleYear === null ? [] : [state.singleYear]
  }
  return [...state.pooledYears].sort((a, b) => a - b)
}

export interface BuilderValidation {
  errors: Partial<Record<'years' | 'age' | 'ageA' | 'ageB' | 'groups' | 'activity', string>>
  valid: boolean
}

/**
 * Fast local validation for immediate feedback only — the API remains the
 * authoritative validator for everything analytical.
 */
export function validateBuilder(
  state: BuilderState,
  availableYears: readonly number[],
): BuilderValidation {
  const errors: BuilderValidation['errors'] = {}

  if (selectedYears(state, availableYears).length === 0) {
    errors.years =
      state.operation === 'trend' ? 'Choose a year range.' : 'Choose at least one year.'
  }
  if (
    state.operation === 'trend' &&
    state.trendFrom !== null &&
    state.trendTo !== null &&
    state.trendFrom > state.trendTo
  ) {
    errors.years = 'The start year cannot be after the end year.'
  }

  const agesInvalid = (population: PopulationRequest) =>
    population.age_min != null &&
    population.age_max != null &&
    population.age_min > population.age_max
  if (agesInvalid(state.population)) errors.age = 'Minimum age cannot exceed maximum age.'
  if (state.operation === 'compare') {
    if (agesInvalid(state.groupA)) errors.ageA = 'Minimum age cannot exceed maximum age.'
    if (agesInvalid(state.groupB)) errors.ageB = 'Minimum age cannot exceed maximum age.'
    if (state.compareBy !== 'custom' && state.labelA === state.labelB) {
      errors.groups = 'Choose two different groups to compare.'
    }
  }
  if (
    state.operation !== 'trend' &&
    state.yearsMode === 'pooled' &&
    state.pooledYears.includes(PARTIAL_YEAR) &&
    state.pooledYears.some((year) => !PARTIAL_WEIGHT_YEARS.includes(year))
  ) {
    errors.years =
      '2020 can be combined only with 2019: the survey paused in spring 2020, so its estimates are weighted differently.'
  }
  if (state.operation === 'trend' && state.splitBy !== null && state.splitGroups.length < 2) {
    errors.groups = 'Choose at least two groups to show.'
  }

  if (
    !state.activity.preset &&
    !(state.activity.include && state.activity.include.length > 0)
  ) {
    errors.activity = 'Choose an activity.'
  }

  return { errors, valid: Object.keys(errors).length === 0 }
}

/** Builds the API request body for the current builder state. */
export function toRequest(
  state: BuilderState,
  availableYears: readonly number[],
): AnalysisRequest {
  const years = selectedYears(state, availableYears)
  const base: EstimateRequest = {
    measure: state.measure,
    activity: state.activity,
    years,
    population: prunePopulation(state.population),
    ...analysisSettings(state.operation, years),
  }
  if (state.operation !== 'compare') return base
  return {
    ...base,
    group_a: prunePopulation(state.groupA),
    group_b: prunePopulation(state.groupB),
    // Empty names would make the result page and difference labels unreadable.
    label_a: state.labelA.trim() || 'Group A',
    label_b: state.labelB.trim() || 'Group B',
  } satisfies CompareRequest
}

/** Rebuilds builder state from a request spec (deep links, "adjust analysis"). */
export function fromRequest(
  operation: Operation,
  spec: AnalysisRequest,
  availableYears: readonly number[],
): BuilderState {
  const state = defaultBuilderState(availableYears)
  state.operation = operation
  state.activity = spec.activity
  if (spec.measure && (KNOWN_MEASURES as readonly string[]).includes(spec.measure)) {
    state.measure = spec.measure
  }
  state.population = spec.population ?? {}

  // The builder can only represent years that exist in the loaded data,
  // each at most once; anything else is dropped WITH a visible note rather
  // than silently changing the shared analysis.
  const requested = [...spec.years].sort((a, b) => a - b)
  const years = [...new Set(requested)].filter(
    (year) => availableYears.length === 0 || availableYears.includes(year),
  )
  if (years.length !== requested.length) {
    state.prefillNote =
      'Some years in this link are not in the survey data here, so the controls leave them out.'
  }
  if (operation === 'trend') {
    state.trendFrom = years[0] ?? state.trendFrom
    state.trendTo = years[years.length - 1] ?? state.trendTo
    const first = years[0]
    const contiguousInData =
      first !== undefined &&
      years.every((year, index) => index === 0 || availableYears.includes(year)) &&
      years.length ===
        availableYears.filter(
          (y) => y >= (years[0] as number) && y <= (years[years.length - 1] as number),
        ).length
    if (years.length > 0 && !contiguousInData) {
      state.prefillNote =
        'This link leaves out some years. The controls show a full range, so updating the chart fills them in.'
    }
  } else if (years.length === 1) {
    state.yearsMode = 'single'
    state.singleYear = years[0] ?? null
  } else {
    state.yearsMode = 'pooled'
    state.pooledYears = years
  }

  if (operation === 'compare') {
    const compare = spec as CompareRequest
    state.groupA = compare.group_a ?? {}
    state.groupB = compare.group_b ?? {}
    state.labelA = compare.label_a ?? 'Group A'
    state.labelB = compare.label_b ?? 'Group B'
    // The builder works out whether these groups are a simple "compare by"
    // once it has the population metadata (deriveCompareBy); until then the
    // custom editors show everything the link sets.
    state.compareBy = 'custom'
  }
  return state
}

/** 2020, the year the survey paused in spring (March 18 – May 9). */
export const PARTIAL_YEAR = 2020
/** The years the 2020 partial-year (pandemic) weights cover. */
const PARTIAL_WEIGHT_YEARS: readonly number[] = [2019, 2020]

/** How every analysis is weighted and how its uncertainty is shown. */
export interface AnalysisSettings {
  weights: WeightScheme
  variance: 'replicate'
  confidence_level: 0.95
}

/**
 * The settings the site chooses for every analysis (review round 5: no
 * "More options"): a 95% confidence interval from the survey's replicate
 * weights, and the weights the years need. The standard multi-year weights
 * have no 2020, so an estimate or comparison that includes 2020 uses the
 * 2020 partial-year (pandemic) weights, which cover 2020 and 2019 only. A
 * trend always uses the multi-year weights: its 2020 is drawn from a
 * separate partial-year estimate (partial2020.ts).
 */
export function analysisSettings(
  operation: Operation,
  years: readonly number[],
): AnalysisSettings {
  const partial =
    operation !== 'trend' &&
    years.includes(PARTIAL_YEAR) &&
    years.every((year) => PARTIAL_WEIGHT_YEARS.includes(year))
  return {
    weights: partial ? 'pandemic' : 'multiyear',
    variance: 'replicate',
    confidence_level: 0.95,
  }
}

/** What the API assumes for a setting a request leaves out. */
const API_DEFAULTS: AnalysisSettings = {
  weights: 'multiyear',
  variance: 'replicate',
  confidence_level: 0.95,
}

/**
 * A shared link's analysis under the site's settings: a link written with
 * other weights, another confidence level or no confidence interval runs as
 * the builder would write it today. Only what differs is rewritten, counting
 * a setting the link leaves out as the API's default, so a link already
 * under the site's settings (a home-page starter's included) keeps its exact
 * bytes, and with them its static-snapshot entry.
 */
export function withAnalysisSettings<T extends AnalysisRequest>(
  operation: Operation,
  spec: T,
): T {
  const settings = analysisSettings(operation, spec.years)
  const settled = { ...spec }
  for (const key of ['weights', 'variance', 'confidence_level'] as const) {
    if (spec[key] !== undefined || settings[key] !== API_DEFAULTS[key]) {
      Object.assign(settled, { [key]: settings[key] })
    }
  }
  return settled
}

/**
 * A trend as the page asks for it: its yearly estimates alone, as no trend
 * draws an interval (the owner's choice) and the survey's replicate weights
 * take some twenty times as long. The estimates are the same either way, and
 * the link keeps the site's settings, as a split trend's does (`seriesSpec`).
 */
export function trendRequest<T extends AnalysisRequest>(spec: T): T {
  return { ...spec, variance: 'none' }
}
