/**
 * What a result covers, for its small print (review round 7). Only lines that
 * apply to this result are written, each from the request alone; nothing is
 * computed. What an activity includes is not said here (the owner's choice):
 * the activity list says it, where an activity is chosen.
 */
import type { AnalysisRequest, CompareRequest, Operation } from '../../api/types'
import { averageDay } from '../../domain/describe'

export interface CoverageInput {
  operation: Operation
  spec: AnalysisRequest
  /** The activity as the result codes it. */
  activity: { include: readonly string[] }
  /** What a split trend's groups differ in ("day_type"), if it is one. */
  splitBy?: string | null
}

/** "Travel related to work" and everything under it: commuting. */
const COMMUTING = '1805'

export function coverageNotes({
  operation,
  spec,
  activity,
  splitBy = null,
}: CoverageInput): string[] {
  const notes: string[] = []
  const compare = operation === 'compare' ? (spec as CompareRequest) : null
  const populations = [spec.population, compare?.group_a, compare?.group_b]
  const filtered = (name: 'has_household_children' | 'day_type') =>
    splitBy === name || populations.some((population) => population?.[name] != null)
  // One figure, or several (a trend's years, a comparison's bars).
  const one = operation === 'estimate'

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
        : averageDay(spec.population)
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
