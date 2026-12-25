/**
 * Human-readable descriptions of analysis specifications and results.
 *
 * Everything here is presentation: deterministic templates over values the
 * API returned or the user chose. Nothing is computed analytically, and the
 * wording stays descriptive ("average time spent…"), never causal.
 */
import type {
  AnalysisRequest,
  CompareRequest,
  CompareResponse,
  Operation,
  PopulationRequest,
} from '../api/types'
import {
  LESS_THAN_A_MINUTE,
  confidenceIntervalName,
  formatMinutesAsDuration,
  formatMinutesDetailed,
  formatPeople,
  formatPercentagePoints,
  formatYears,
} from '../utils/format'
import { dayPart } from './dayParts'

/**
 * Removes parentheticals that reference internal BLS variable names
 * (e.g. "(TRCHILDNUM > 0)", "(TELFS): …") from API descriptions before
 * showing them to nontechnical users. Presentation only — the full
 * descriptions remain available in the project documentation.
 */
export function stripVariableJargon(text: string): string {
  return text
    .replace(/\s*\([^)]*[A-Z]{4,}[^)]*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** "some_college_or_associate" → "Some college or associate". */
export function humanize(value: string): string {
  const spaced = value.replaceAll('_', ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

const REGION_NAMES: Record<string, string> = {
  '1': 'Northeast',
  '2': 'Midwest',
  '3': 'South',
  '4': 'West',
}

const VALUE_LABELS: Record<string, Record<string, string>> = {
  // As every result names them (review round 7: the filter said "Male").
  sex: { male: 'Men', female: 'Women' },
  employment_status: {
    employed: 'Employed',
    unemployed: 'Unemployed',
    not_in_labor_force: 'Not in the labor force',
  },
  education_level: {
    less_than_high_school: 'Less than high school',
    high_school: 'High school',
    some_college_or_associate: 'Some college or associate degree',
    bachelor_or_higher: "Bachelor's degree or higher",
  },
  day_type: { weekday: 'Weekdays', weekend: 'Weekends' },
  region: REGION_NAMES,
}

/** Display label for a population dimension value (falls back to humanizing it). */
export function valueLabel(dimension: string, value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const mapped = VALUE_LABELS[dimension]?.[String(value)]
  if (mapped !== undefined) return mapped
  return typeof value === 'string' ? humanize(value) : String(value)
}

export function dimensionLabel(name: string): string {
  const overrides: Record<string, string> = {
    age_min: 'Minimum age',
    age_max: 'Maximum age',
    sex: 'Sex',
    employment_status: 'Employment',
    has_household_children: 'Children under 18 at home',
    region: 'Region',
    state_fips: 'State (FIPS code)',
    education_level: 'Education',
    day_type: 'Day of week',
    diary_date_min: 'Diaries from',
    diary_date_max: 'Diaries through',
  }
  return overrides[name] ?? humanize(name)
}

/** No filter at all, in the words the builder uses (review round 4). */
const EVERYONE = 'Everyone age 15 and over'

/** Short phrase describing a population filter, e.g. "Women · Ages 25–54". */
export function populationPhrase(population: PopulationRequest | undefined): string {
  if (!population) return EVERYONE
  const parts: string[] = []

  if (population.sex != null) parts.push(population.sex === 'female' ? 'Women' : 'Men')
  const { age_min, age_max } = population
  if (age_min != null && age_max != null) parts.push(`ages ${age_min}–${age_max}`)
  else if (age_min != null) parts.push(`ages ${age_min} and over`)
  else if (age_max != null) parts.push(`age ${age_max} or younger`)
  if (population.employment_status != null) {
    parts.push(valueLabel('employment_status', population.employment_status).toLowerCase())
  }
  if (population.education_level != null) {
    parts.push(valueLabel('education_level', population.education_level).toLowerCase())
  }
  if (population.has_household_children != null) {
    // The builder's words (review round 6, D10): "Children at home".
    parts.push(
      population.has_household_children ? 'with children at home' : 'without children at home',
    )
  }
  if (population.region != null)
    parts.push(REGION_NAMES[String(population.region)] ?? `region ${population.region}`)
  if (population.state_fips != null) parts.push(`state FIPS ${population.state_fips}`)
  if (population.day_type != null) {
    parts.push(population.day_type === 'weekend' ? 'weekend days' : 'weekdays')
  }
  if (population.diary_date_min != null) parts.push(`from ${population.diary_date_min}`)
  if (population.diary_date_max != null) parts.push(`through ${population.diary_date_max}`)

  if (parts.length === 0) return EVERYONE
  return upperFirst(parts.join(' · '))
}

/**
 * The plain descriptions built-in groups had before review round 6 ("With
 * household children"). A link shared then still names built-in groups (the
 * owner's decision D10), so it gains no "Groups compared" note (R14).
 */
const EARLIER_PHRASES: readonly (readonly [string, string])[] = [
  ['with children at home', 'with household children'],
  ['without children at home', 'without household children'],
]

/**
 * Whether a group's label is the plain description of its own filters — a
 * built-in group's name — rather than a link's or a visitor's own label,
 * which is kept as written (R14). An earlier plain description counts too.
 */
export function isPlainGroupLabel(
  label: string,
  filters: PopulationRequest | undefined,
): boolean {
  const phrase = populationPhrase(filters)
  if (label === phrase) return true
  const earlier = EARLIER_PHRASES.reduce(
    (text, [now, before]) =>
      text.replace(now, before).replace(upperFirst(now), upperFirst(before)),
    phrase,
  )
  return earlier !== phrase && label === earlier
}

const EDUCATION_PHRASES: Record<string, string> = {
  less_than_high_school: 'without a high school diploma',
  high_school: 'with a high school diploma and no college',
  some_college_or_associate: 'with some college or an associate degree',
  bachelor_or_higher: "with a bachelor's degree or higher",
}

/**
 * The population as the people a sentence talks about: "Americans age 15
 * and over", "women ages 25–54", "employed men with children under 18 at
 * home", "people with a bachelor's degree or higher" (review round 4: the
 * heading form, "Women · Ages 25–54", read badly inside a sentence). Day of
 * week and diary dates are not people, and are left out.
 */
export function peoplePhrase(population: PopulationRequest | undefined): string {
  const p = population ?? {}
  const before: string[] = []
  const after: string[] = []
  const clauses: string[] = []
  if (p.employment_status === 'employed' || p.employment_status === 'unemployed') {
    before.push(p.employment_status)
  } else if (p.employment_status != null) {
    after.push(valueLabel('employment_status', p.employment_status).toLowerCase())
  }
  const noun = p.sex === 'female' ? 'women' : p.sex === 'male' ? 'men' : 'people'
  if (p.age_min != null && p.age_max != null) after.unshift(`ages ${p.age_min}–${p.age_max}`)
  else if (p.age_min != null) after.unshift(`ages ${p.age_min} and over`)
  else if (p.age_max != null) after.unshift(`age ${p.age_max} or younger`)
  if (p.education_level != null) {
    clauses.push(
      EDUCATION_PHRASES[p.education_level] ??
        `with education: ${valueLabel('education_level', p.education_level).toLowerCase()}`,
    )
  }
  if (p.has_household_children != null) {
    clauses.push(
      p.has_household_children
        ? 'with children under 18 at home'
        : 'without children under 18 at home',
    )
  }
  if (p.region != null) {
    const region = REGION_NAMES[String(p.region)]
    after.push(region ? `in the ${region}` : `in region ${p.region}`)
  }
  if (p.state_fips != null) after.push(`in state FIPS ${p.state_fips}`)
  if (before.length === 0 && noun === 'people' && after.length === 0 && clauses.length === 0) {
    return 'Americans age 15 and over'
  }
  return [...before, noun, ...after, clauses.join(' and ')].filter(Boolean).join(' ')
}

/** The kind of day a daily share is a share on: "an average day", "an average weekday". */
export function averageDay(population: PopulationRequest | undefined): string {
  if (population?.day_type === 'weekend') return 'an average weekend day'
  if (population?.day_type === 'weekday') return 'an average weekday'
  return 'an average day'
}

/**
 * A comparison's shared population — it restricts both groups — or null when
 * it restricts nothing. The result page names it outside its collapsed
 * panels (review round 3).
 */
export function sharedPopulationPhrase(spec: AnalysisRequest): string | null {
  const phrase = populationPhrase(spec.population)
  return phrase === EVERYONE ? null : phrase
}

/**
 * Whether an activity's name is one the site writes: a preset's own (the
 * selection exactly that preset), the survey's own name for its one
 * activity code (`surveyNames`, code → name), or that of a part of the home
 * page's whole day (`dayPart`, exactly its codes). Any other name is a link's.
 */
export function isBuiltInActivity(
  activity: AnalysisRequest['activity'],
  presets: readonly { label: string; include: string[]; exclude: string[] }[],
  surveyNames?: ReadonlyMap<string, string>,
): boolean {
  if (activity.preset != null || dayPart(activity) !== undefined) return true
  const codes = activity.include ?? []
  const sameCodes = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && [...a].sort().join() === [...b].sort().join()
  if (
    presets.some(
      (preset) =>
        preset.label === activity.label &&
        sameCodes(preset.include, codes) &&
        sameCodes(preset.exclude, activity.exclude ?? []),
    )
  ) {
    return true
  }
  const surveyName =
    codes.length === 1 && (activity.exclude?.length ?? 0) === 0
      ? surveyNames?.get(codes[0] as string)
      : undefined
  return surveyName !== undefined && activity.label === surveyName
}

/**
 * Labels a share link chose, set against what was computed (R14 in
 * docs/security.md). A comparison's group names are free text, so when a
 * name is not the plain description of its group's filters the note says
 * which filters it stands for. An activity's name is free text too, so
 * the note names its activity codes when the name is not one the site
 * writes for exactly those codes (`isBuiltInActivity`). The builder and the
 * home page write no other, so their links never carry this note (review
 * round 5); while the survey's names are unknown, nothing is said about the
 * activity. Null when there is nothing to add.
 */
export function definitionNote(
  operation: Operation,
  spec: AnalysisRequest,
  presets: readonly { label: string; include: string[]; exclude: string[] }[] = [],
  surveyNames?: ReadonlyMap<string, string>,
): string | null {
  const parts: string[] = []
  if (operation === 'compare') {
    const compare = spec as CompareRequest
    const groups = [
      { label: compare.label_a ?? 'Group A', filters: compare.group_a },
      { label: compare.label_b ?? 'Group B', filters: compare.group_b },
    ].map((group) => ({ ...group, phrase: populationPhrase(group.filters) }))
    if (groups.some((group) => !isPlainGroupLabel(group.label, group.filters))) {
      parts.push(
        `Groups compared: ${groups.map((group) => `${group.label} (${group.phrase.toLowerCase()})`).join(' and ')}.`,
      )
    }
  }
  const activity = spec.activity
  const codes = activity.include ?? []
  if (
    codes.length > 0 &&
    activity.label != null &&
    activity.label !== '' &&
    surveyNames !== undefined &&
    !isBuiltInActivity(activity, presets, surveyNames)
  ) {
    // In words, with the codes themselves (review round 4: "Activity code
    // 15." alone meant nothing to a reader).
    const name = `“${activityName(activity.label)}”`
    // A two- or four-digit code is a category: it includes every activity
    // under it.
    const broad = codes.some((code) => code.length < 6)
    let text = `${name} here means survey activity ${codes.length === 1 ? 'code' : 'codes'} ${codes.join(', ')}`
    if (broad) text += ` and the activities under ${codes.length === 1 ? 'it' : 'them'}`
    if (activity.exclude && activity.exclude.length > 0) {
      text += `, except ${activity.exclude.join(', ')}`
    }
    parts.push(`${text}.`)
  }
  return parts.length > 0 ? parts.join(' ') : null
}

/** Display label for the spec's activity selection (before results arrive). */
/**
 * The presets' names while the preset list is still on its way (without a
 * static snapshot): the heading read "Sleep" for "sleep" until it arrived
 * (review round 6). The list's own label always wins once it is here.
 */
const PRESET_NAMES: Readonly<Record<string, string>> = {
  sleep: 'Sleeping',
  watching_tv: 'Watching TV',
  housework: 'Housework',
  eating_and_drinking: 'Eating and drinking',
  eating_and_drinking_bls_table: 'Eating and drinking',
  household_activities_bls_table: 'Household activities',
  leisure_and_sports_bls_table: 'Leisure and sports',
  work_main_and_other_jobs: 'Working (main and other jobs)',
  work_related_bls_table: 'Working and work-related activities',
}

export function activityLabelFromSpec(
  spec: AnalysisRequest,
  presetLabels?: ReadonlyMap<string, string>,
): string {
  const activity = spec.activity
  if (activity.preset != null) {
    return (
      presetLabels?.get(activity.preset) ??
      PRESET_NAMES[activity.preset] ??
      humanize(activity.preset)
    )
  }
  if (activity.label != null && activity.label !== '') return activity.label
  const codes = activity.include ?? []
  if (codes.length === 1) return `Activity ${codes[0]}`
  return `Custom selection (${codes.length} codes)`
}

/**
 * Page/result title, e.g. "Sleeping — Ages 25–54 — 2025"; for a comparison
 * "Sleeping — Men vs Women — 2025", plus its shared population when one
 * restricts both groups ("… — Men vs Women — Age 65+ — 2025", review round 3).
 */
export function analysisTitle(
  operation: Operation,
  spec: AnalysisRequest,
  activityLabel: string,
): string {
  const parts = [activityName(activityLabel)]
  if (operation === 'compare') {
    const compare = spec as CompareRequest
    parts.push(`${compare.label_a ?? 'Group A'} vs ${compare.label_b ?? 'Group B'}`)
    const shared = sharedPopulationPhrase(spec)
    if (shared !== null) parts.push(shared)
  } else {
    parts.push(populationPhrase(spec.population))
  }
  parts.push(formatYears(spec.years))
  return parts.filter((part) => part !== '').join(' — ')
}

const MEASURE_NAMES: Record<string, string> = {
  average_minutes_per_day: 'Average time per day',
  participation_rate: 'Share of people who do it',
  average_minutes_per_participant: 'Time among those who do it',
  participants_per_day: 'Number of people who do it',
}

/** Display name of a statistic, e.g. "Average time per day". */
export function measureName(measure: string): string {
  return MEASURE_NAMES[measure] ?? humanize(measure)
}

/**
 * Splits a definition qualifier off an activity label for display:
 * "Leisure and sports (BLS table A-1 definition)" → name "Leisure and
 * sports", qualifier "As defined in BLS table A-1". The site shows the
 * name only; where two presets would share one, the pickers offer just the
 * BLS-table one (`offeredPresets`).
 */
export function splitActivityLabel(label: string): { name: string; qualifier: string | null } {
  const match = label.match(/^(.+?)\s*\((BLS table [^)]*?)\s+definition\)\s*$/i)
  if (!match) return { name: label, qualifier: null }
  return { name: match[1] as string, qualifier: `As defined in ${match[2] as string}` }
}

/**
 * Plain names for the survey's top-level categories whose own names are
 * hard going ("Caring For & Helping Household (HH) Members"), keyed by the
 * survey's exact name: a name the survey changes falls back to the general
 * clean-up below.
 */
const PLAIN_CATEGORY_NAMES: Record<string, string> = {
  'Personal Care Activities': 'Personal care, including sleep',
  'Caring For & Helping Household (HH) Members': 'Caring for household members',
  'Caring For & Helping Nonhousehold (NonHH) Members': 'Helping people outside the household',
  'Consumer Purchases': 'Shopping',
  'Professional & Personal Care Services': 'Using professional and personal services',
  'Household Services': 'Using household services',
  'Government Services & Civic Obligations': 'Government services and civic duties',
  'Volunteer Activities': 'Volunteering',
  'Telephone Calls': 'Phone calls',
}

/**
 * The survey's activity names read as plain words: "HH" spelled out, "&"
 * as "and", Title Case as sentence case ("Activities Related to HH
 * Children's Education" → "Activities related to household children's
 * education"). Words in capitals ("TV") keep them. Only letters' case and
 * these abbreviations change, never the words (review round 4).
 */
export function plainActivityName(name: string): string {
  const plain = PLAIN_CATEGORY_NAMES[name]
  if (plain !== undefined) return plain
  const text = name
    .replace(/\s*\((?:HH|NonHH)\)/g, '')
    .replace(/\bnon-?hh\b/gi, 'non-household')
    .replace(/\bhh\b/gi, 'household')
    .replace(/\s+&\s+/g, ' and ')
    .replace(/\bw\/\s*/g, 'with ')
  const [first = '', ...rest] = text.split(' ')
  // Title Case: a later word starts with a capital followed by lowercase.
  if (!rest.some((word) => /^\(?\p{Lu}\p{Ll}/u.test(word))) return upperFirst(text)
  const lower = (word: string, start: RegExp) =>
    word.replace(
      start,
      (_, before: string, letter: string) => `${before}${letter.toLowerCase()}`,
    )
  const lowered = rest.map((word) => lower(word, /(^|[(/-])(\p{Lu})(?=\p{Ll})/gu))
  // The first word keeps its capital, but not after a hyphen or a slash
  // (review round 6: "Work-Related" read "work-Related" in a hint).
  return upperFirst([lower(first, /([(/-])(\p{Lu})(?=\p{Ll})/gu), ...lowered].join(' '))
}

/**
 * An activity's name as the site shows it: without a definition qualifier,
 * in plain words (`plainActivityName`).
 */
export function activityName(label: string): string {
  return plainActivityName(splitActivityLabel(label).name)
}

/**
 * The presets a picker offers: each under its plain name and, where two
 * share one ("Eating and drinking"), only the one as defined in the BLS
 * published tables, so no two choices read the same.
 */
export function offeredPresets<T extends { label: string }>(presets: readonly T[]): T[] {
  const byName = new Map<string, T>()
  for (const preset of presets) {
    const name = activityName(preset.label)
    const kept = byName.get(name)
    const official = (label: string) => splitActivityLabel(label).qualifier !== null
    if (kept === undefined || (official(preset.label) && !official(kept.label))) {
      byName.set(name, preset)
    }
  }
  return presets.filter((preset) => byName.get(activityName(preset.label)) === preset)
}

export interface ResultHeading {
  /** The activity (and, for a comparison, the two groups). */
  title: string
  /** Everything else, said once: the statistic, the people, the years. */
  details: string
}

/** What a trend is split by: the choice and its name ("Sex"), and the filters its groups share. */
export interface HeadingSplit {
  by: string
  label: string
  shared: PopulationRequest
}

/**
 * A chart's title and the line under it: the activity (and a comparison's
 * two groups), then what was measured, for whom, when — each said once,
 * without the activity's definition parenthetical. The title names what the
 * chart shows, never what it found (the owner's choice). Both are part of the
 * chart's card, so a picture of the card says who it covers
 * (review round 7): nobody left out is "Americans age 15 and over", or
 * "Americans" where the groups themselves are ages.
 */
export function resultHeading(
  operation: Operation,
  spec: AnalysisRequest,
  activityLabel: string,
  split: HeadingSplit | null = null,
): ResultHeading {
  const name = activityName(activityLabel)
  const measure = measureName(spec.measure ?? 'average_minutes_per_day')
  const everyone = (byAge: boolean) => (byAge ? 'Americans' : peoplePhrase(undefined))
  let title = name
  let statistic = measure
  let people: string
  if (operation === 'compare') {
    const compare = spec as CompareRequest
    title = `${name}: ${comparedGroups(compare)}`
    const shared = sharedPopulationPhrase(spec)
    people =
      shared !== null
        ? `Both groups: ${shared}`
        : everyone([compare.group_a, compare.group_b].some(hasAges))
  } else if (split !== null) {
    // The chart's legend names the groups; this says what they differ in.
    statistic = `${measure} by ${split.label.toLowerCase()}`
    people =
      sharedPopulationPhrase({ ...spec, population: split.shared }) ??
      everyone(split.by === 'age')
  } else {
    people = sharedPopulationPhrase(spec) ?? everyone(false)
  }
  return {
    title,
    details: [statistic, people, formatYears(spec.years)]
      .filter((detail) => detail !== '')
      .join(' · '),
  }
}

function hasAges(population: PopulationRequest | undefined): boolean {
  return population?.age_min != null || population?.age_max != null
}

/**
 * A comparison's two groups in its heading: "Men vs Women", or, for the
 * built-in groups by children at home, "with and without children at home"
 * (review round 7: the two labels filled three lines of a phone).
 */
function comparedGroups(spec: CompareRequest): string {
  const { group_a: a, group_b: b, label_a: labelA, label_b: labelB } = spec
  const byChildren = [a, b].every(
    (group) =>
      group != null &&
      group.has_household_children != null &&
      Object.entries(group).every(
        ([name, value]) => name === 'has_household_children' || value == null,
      ),
  )
  if (
    byChildren &&
    a?.has_household_children !== b?.has_household_children &&
    isPlainGroupLabel(labelA ?? '', a) &&
    isPlainGroupLabel(labelB ?? '', b)
  ) {
    return 'with and without children at home'
  }
  return `${labelA ?? 'Group A'} vs ${labelB ?? 'Group B'}`
}

export interface DifferenceDescription {
  /**
   * The difference as a data line shows it, in the estimate's own form
   * (review round 6): "23m more a day for men", "0.4 percentage points
   * higher on weekdays", "No difference".
   */
  amount: string
  /**
   * Its confidence interval, read from the larger group's side so no group
   * is named twice: "95% confidence interval: 14m to 33m", "…: 4m less to
   * 4m more"; null without one.
   */
  interval: string | null
}

/**
 * Which group a difference is larger for: "for men", or "on weekdays" for a
 * built-in group of days. A built-in group's label is the plain description
 * of its own filters; any other label is a link's or a visitor's own, kept as
 * written (R14).
 */
function towardsGroup(
  label: string,
  groupFilters: PopulationRequest | undefined,
  population: PopulationRequest | undefined,
): string {
  if (groupFilters === undefined || !isPlainGroupLabel(label, groupFilters)) {
    return `for ${label}`
  }
  return groupFilters.day_type != null
    ? `on ${lowerFirst(label)}`
    : `for ${peoplePhrase(population)}`
}

/**
 * A comparison's difference in words, from the API's own (group A − group
 * B): how much larger the larger group's estimate is, and the confidence
 * interval as a range of "more for A / more for B". It reads the interval's
 * signs and computes nothing. `spec` (the request) tells built-in group names
 * from a link's own.
 */
export function describeDifference(
  result: CompareResponse,
  spec?: CompareRequest,
): DifferenceDescription {
  const { difference, label_a: labelA, label_b: labelB } = result
  const unit = difference.unit
  const larger = difference.value > 0 ? 'a' : difference.value < 0 ? 'b' : null
  const populationOf = (group: CompareResponse['group_a']) =>
    (group.spec as { population?: PopulationRequest }).population
  const towards =
    larger === 'b'
      ? towardsGroup(labelB, spec?.group_b, populationOf(result.group_b))
      : towardsGroup(labelA, spec?.group_a, populationOf(result.group_a))

  const isTime = isDuration(unit)
  const isShare = unit === 'proportion_of_population'
  const size = (value: number): string =>
    isTime
      ? Math.round(Math.abs(value)) === 0
        ? LESS_THAN_A_MINUTE
        : formatMinutesAsDuration(Math.abs(value))
      : isShare
        ? formatPercentagePoints(Math.abs(value))
        : formatPeople(Math.abs(value))
  const amount =
    larger === null
      ? 'No difference'
      : `${size(difference.value)} ${isShare ? 'higher' : 'more'}${isTime ? ' a day' : ''} ${towards}`

  const { ci_lower: lower, ci_upper: upper, confidence_level: level } = difference
  let interval: string | null = null
  if (lower != null && upper != null && level != null) {
    // Read from the larger group's side (A − B, or B − A when B is larger):
    // only the sign changes, and no group is named again.
    const side = larger === 'b' ? -1 : 1
    const low = Math.min(side * lower, side * upper)
    const high = Math.max(side * lower, side * upper)
    const [less, more] = isTime
      ? ['less', 'more']
      : isShare
        ? ['lower', 'higher']
        : ['fewer', 'more']
    // Durations in the estimate's form ("14m", "3h 4m"); a decimal of a
    // minute only where the ends would otherwise read the same — two ends
    // on one side, or an end under half a minute ("0.3m less").
    const sameMinute =
      (low >= 0 || high <= 0) &&
      formatMinutesAsDuration(Math.abs(low)) === formatMinutesAsDuration(Math.abs(high))
    const bound = (value: number): string =>
      isTime
        ? sameMinute || Math.round(Math.abs(value)) === 0
          ? `${formatMinutesDetailed(Math.abs(value))}m`
          : formatMinutesAsDuration(Math.abs(value))
        : isShare
          ? formatPercentagePoints(Math.abs(value), false)
          : formatPeople(Math.abs(value))
    let range: string
    if (low >= 0) {
      range = `${bound(low)} to ${bound(high)}${isShare ? ' percentage points' : ''}`
    } else if (high <= 0) {
      range = `${bound(low)} ${less} to ${bound(high)} ${less}`
    } else {
      range = `${bound(low)} ${less} to ${bound(high)} ${more}`
    }
    interval = `${confidenceIntervalName(level)}: ${range}${larger === null ? ` ${towards}` : ''}`
  }
  return { amount, interval }
}

function isDuration(unit: string): boolean {
  return unit === 'minutes_per_day' || unit === 'minutes_per_day_of_participants'
}

/** "Average time…" → "average time…" (only the sentence's own first word; "TV…" stays). */
function lowerFirst(text: string): string {
  if (/^\p{Lu}{2,}\b/u.test(text)) return text
  return text.charAt(0).toLowerCase() + text.slice(1)
}

/** "men spent…" → "Men spent…". */
function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The home page's whole day in a sentence: its longest parts, longest first. */
export function interpretDay(names: readonly string[]): string {
  const [first = '', ...rest] = names
  const last = rest.at(-1)
  if (last === undefined) return ''
  const before = [first, ...rest.slice(0, -1).map(lowerFirst)].join(', ')
  return `${before} and ${lowerFirst(last)} take up the most time.`
}
