/**
 * What a result covers, for its small print (review round 7): the builder
 * says that sleeping includes sleeplessness, but a shared link opens the
 * result. Only lines that apply to this result are written, each from the
 * request and the survey's own activity list; nothing is computed.
 */
import type { AnalysisRequest, CompareRequest, Operation } from '../../api/types'
import { dayPart } from '../../domain/dayParts'
import { activityName, dayPhrase } from '../../domain/describe'
import { includedList, type LexiconIndex } from '../activities/lexicon'

export interface CoverageInput {
  operation: Operation
  spec: AnalysisRequest
  /** The activity as the result names and codes it. */
  activity: { label: string; include: readonly string[]; exclude: readonly string[] }
  /**
   * Whether that name is the site's own (`isBuiltInActivity`). A link's own
   * name is explained by `definitionNote` and never said to include anything.
   */
  builtInName: boolean
  /** The survey's activities; null while they are unknown. */
  index: LexiconIndex | null
  /** What a split trend's groups differ in ("day_type"), if it is one. */
  splitBy?: string | null
}

/** "Travel related to work" and everything under it: commuting. */
const COMMUTING = '1805'

export function coverageNotes({
  operation,
  spec,
  activity,
  builtInName,
  index,
  splitBy = null,
}: CoverageInput): string[] {
  const notes: string[] = []
  const compare = operation === 'compare' ? (spec as CompareRequest) : null
  const populations = [spec.population, compare?.group_a, compare?.group_b]
  const filtered = (name: 'has_household_children' | 'day_type') =>
    splitBy === name || populations.some((population) => population?.[name] != null)
  // One figure, or several (a trend's years, a comparison's bars).
  const one = operation === 'estimate'

  const covers = dayPart(activity)?.covers
  if (covers !== undefined) {
    // A part of the home page's whole day that joins categories: the
    // survey's list named two of twenty (review round 7).
    notes.push(`“${activityName(activity.label)}” covers ${covers}.`)
  } else if (builtInName && index !== null) {
    const name = activityName(activity.label)
    const { names, unnamed } = index.included(activity.include, activity.exclude)
    // That sleeping includes sleeping says nothing.
    const others = names.filter((each) => each.toLowerCase() !== name.toLowerCase())
    if (others.length > 0) {
      // All of a short list; two of a longer one, as a phone's small print is
      // long enough already.
      const limit = others.length + unnamed <= 3 ? 3 : 2
      // Quoted, so a name in the plural reads right too (“Household activities” includes).
      notes.push(`“${name}” includes ${includedList({ names: others, unnamed }, limit)}.`)
    }
  }
  if (filtered('has_household_children')) {
    notes.push(
      "Children at home means anyone under 18 in the household, not only the person's own.",
    )
  }
  if (spec.measure === 'participation_rate') {
    // Weekdays against weekends: no one kind of day to name.
    const day =
      spec.population?.day_type == null && filtered('day_type')
        ? 'a single day'
        : dayPhrase(spec.population).average
    notes.push(
      `${one ? 'This' : 'Each figure'} is the share on ${day}, not the share who ever do it.`,
    )
  }
  if (
    spec.measure === 'average_minutes_per_participant' &&
    activity.include.length > 0 &&
    activity.include.every((code) => code.startsWith(COMMUTING))
  ) {
    notes.push(`${one ? 'This' : 'Each figure'} is the whole day's travel, there and back.`)
  }
  return notes
}
