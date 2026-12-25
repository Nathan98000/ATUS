/**
 * Plain-language versions of the API's methodological notes.
 *
 * The API words its `warnings` and each trend year's `unavailable_reason`
 * for analysts (BLS variable names, replicate variance, the activity
 * lexicon). Result pages show every note in plain language instead. A note
 * this module does not recognize is shown exactly as the API wrote
 * it, as a caveat: a new note is never hidden or softened. Four notes are
 * left out, true of every result of their kind and saying nothing about
 * this one: that activity codes are harmonized across years (review round
 * 5), that a difference's interval allows for both groups coming from the
 * same survey (review round 7), where education comes from, and that a
 * weekday's or a weekend day's figure is not the whole week's (the owner's
 * choice; the About page explains all but the first).
 */

/** The API's notes that are not shown (see above). */
const OMITTED_NOTES = [
  /^Activity codes use the BLS-harmonized\b/,
  /^The difference's standard error uses per-replicate differences\b/,
  /^Education comes from the CPS interview\b/,
  /^Day-type estimates represent the average such day\b/,
]

/** The API's note about a confidence interval's own ends. */
const INTERVAL_NOTE = /^Confidence interval truncated to \[0, 1\]/

const PLAIN_NOTES: readonly {
  pattern: RegExp
  present: (match: RegExpMatchArray) => string
}[] = [
  {
    pattern: /^Pandemic weights\b/,
    // In plain words, without "weights" (review round 6); true of 2020
    // alone and of 2019 with 2020, the only years these weights cover.
    present: () =>
      '2020 is a partial year. These figures cover only the weeks the survey ran normally (January 1 – March 17 and May 10 – December 31), so they are not full-year figures.',
  },
  {
    pattern: /^Pooled estimate: represents the average day across (\d+) survey years\b/,
    present: (match) =>
      `This is an average day across ${match[1]} survey years combined, not a single year.`,
  },
  {
    pattern: INTERVAL_NOTE,
    present: () =>
      'The confidence interval was cut off at 0% or 100%. For rates this close to the edge, it is only approximate.',
  },
  {
    pattern: /^Roster age is topcoded\b/,
    present: () =>
      'The survey records the oldest ages as a group (80 and over in 2003–04, 85 and over since 2005), so age limits of 80 or more select those groups, not exact ages.',
  },
]

/** One API warning in plain language (unrecognized: verbatim). */
export function presentNote(warning: string): string {
  for (const { pattern, present } of PLAIN_NOTES) {
    const match = warning.match(pattern)
    if (match) return present(match)
  }
  return warning
}

/** The API's notes for a page that shows no interval: one number (the owner's choice). */
export function withoutIntervalNotes(warnings: readonly string[]): string[] {
  return warnings.filter((warning) => !INTERVAL_NOTE.test(warning))
}

/** The API's notes a result page shows (all but the omitted ones). */
export function shownWarnings(warnings: readonly string[]): string[] {
  return warnings.filter((warning) => !OMITTED_NOTES.some((note) => note.test(warning)))
}

/**
 * Fewer people than this behind a figure, and the page says it is too few
 * to rely on (review round 6, the owner's decision D7). A choice of the
 * site's, not a rule of the survey's: the counts are the API's own, and
 * nothing is computed from them.
 */
export const FEW_DIARIES = 100

/** The API's two counts for a figure: the people surveyed, and how many of them did the activity. */
export interface SurveyCounts {
  n_respondents: number
  n_participants?: number | null
}

/**
 * How many people a figure rests on. "Time among those who do it" is an
 * average over only the people who did the activity on their diary day, so
 * it rests on them, not on everyone surveyed (review round 7: 1h 48m of
 * dancing, from 11 people, read "Based on 6,146 people's diaries" and
 * carried no caution). Every other measure rests on everyone surveyed.
 */
function behind(counts: SurveyCounts, measure: string): { people: number; didIt: boolean } {
  return measure === 'average_minutes_per_participant' && counts.n_participants != null
    ? { people: counts.n_participants, didIt: true }
    : { people: counts.n_respondents, didIt: false }
}

const count = (value: number): string => value.toLocaleString('en-US')

/**
 * The caution for a figure resting on few people, or null, and for a zero
 * because none of the people surveyed did the activity, however many they
 * were: it would otherwise read as certainty. `who` names the group for a
 * comparison's bar, whose caution also says what the bar's interval is worth
 * (0 to 0 where nobody did it, as every replicate estimate is zero); one
 * number is shown without its interval.
 */
export function fewDiariesNote(
  counts: SurveyCounts,
  measure: string,
  who?: string,
): string | null {
  const { people, didIt } = behind(counts, measure)
  if (people >= FEW_DIARIES) {
    if (counts.n_participants !== 0) return null
    return who === undefined
      ? `None of the ${count(people)} people surveyed did this on their diary day.`
      : `None of the ${count(people)} people surveyed for the bar “${who}” did this on their diary day, which is why the confidence interval is 0 to 0.`
  }
  const noneDidIt = counts.n_participants === 0 && people > 0
  if (who === undefined) {
    const text = didIt
      ? `Only ${count(people)} of the people surveyed did this on their diary day, too few to rely on.`
      : `Only ${people === 1 ? "1 person's" : `${count(people)} people's`} responses are behind this figure, too few to rely on.`
    return noneDidIt ? `${text} None of them did this on their diary day.` : text
  }
  const bar = `the bar “${who}”`
  let text: string
  if (didIt) {
    text = `Only ${count(people)} of the people surveyed for ${bar} did this on their diary day, too few to rely on.`
  } else {
    const diaries =
      people === 1 ? "1 person's diary is" : `${count(people)} people's diaries are`
    text = `Only ${diaries} behind ${bar}, too few to rely on.`
  }
  text += ' With so few, the 95% confidence interval can understate the uncertainty.'
  if (noneDidIt) {
    text += ' None of them did this on their diary day, which is why the interval is 0 to 0.'
  }
  return text
}

/**
 * The same caution for a trend with points resting on few people, or null:
 * `points` are the drawn points' counts (null: a year with no estimate);
 * `band` says whether the chart draws a confidence band (a split trend
 * draws none).
 */
export function fewDiariesTrendNote(
  points: readonly (SurveyCounts | null)[],
  measure: string,
  band: boolean,
): string | null {
  const few = points
    .map((point) => (point === null ? null : behind(point, measure)))
    .find((basis) => basis !== null && basis.people < FEW_DIARIES)
  if (few == null) return null
  const people = few.didIt
    ? `${FEW_DIARIES} people who did this on their diary day`
    : `${FEW_DIARIES} people's diaries`
  return `Some points rest on fewer than ${people}, too few to rely on.${
    band ? ' With so few, the shaded band can understate the uncertainty there.' : ''
  }`
}

/** The small print's count for one figure: how many people are behind it. */
export function sampleNote(counts: SurveyCounts, measure: string): string {
  const { people, didIt } = behind(counts, measure)
  if (!didIt) {
    return people === 1
      ? "Based on 1 person's responses."
      : `Based on ${count(people)} people's responses.`
  }
  const surveyed = `of ${count(counts.n_respondents)} surveyed`
  return `Based on the ${people === 1 ? '1 person' : `${count(people)} people`}, ${surveyed}, who did this on their diary day.`
}

/** The same for a comparison's two bars. */
export function compareSampleNote(
  groups: readonly { label: string; counts: SurveyCounts }[],
  measure: string,
): string {
  const didIt = groups.every((group) => behind(group.counts, measure).didIt)
  const parts = groups.map(({ label, counts }) =>
    didIt
      ? `${label} ${count(counts.n_participants ?? 0)} of ${count(counts.n_respondents)} surveyed`
      : `${label} ${count(counts.n_respondents)}`,
  )
  return didIt
    ? `People behind each bar, who did this on their diary day: ${parts.join(' · ')}.`
    : `Diaries behind each bar: ${parts.join(' · ')}.`
}

/** Why a trend year has no estimate, in plain language (unrecognized: verbatim). */
export function presentUnavailableReason(reason: string | null | undefined): string {
  if (reason == null || reason.trim() === '') return 'No estimate is available for this year.'
  if (/^TUFNWGTP is undefined for 2020\b/.test(reason)) {
    return 'Data collection paused in spring 2020 because of COVID-19, so there is no full-year estimate comparable with other years.'
  }
  if (/^no respondents match the population filters\b/i.test(reason)) {
    return 'No survey respondents match the selected group in this year.'
  }
  return reason
}

/** The same reason in a few words, for a chart's tooltip (unrecognized: verbatim). */
export function shortUnavailableReason(reason: string | null | undefined): string {
  if (reason != null && /^TUFNWGTP is undefined for 2020\b/.test(reason)) {
    return 'the survey paused in spring 2020 (COVID-19).'
  }
  if (reason != null && /^no respondents match the population filters\b/i.test(reason)) {
    return 'no survey respondents in this group that year.'
  }
  return presentUnavailableReason(reason)
}
