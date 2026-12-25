/**
 * The chart in one line, with "Change": where the controls are below the
 * chart (a phone, a tablet, a zoomed page), this is above it, so the way to
 * them is in view before the chart is (review round 7).
 */
import type { AnalysisRequest, Operation } from '../../api/types'
import { activityName, populationPhrase } from '../../domain/describe'
import { formatYears } from '../../utils/format'
import type { ResolvedSplit } from '../population/compareGroups'
import { prunePopulation } from './state'

export function ChartBar({
  operation,
  spec,
  split,
  shared,
  activityLabel,
  onChange,
}: {
  operation: Operation
  spec: AnalysisRequest
  split: ResolvedSplit | null
  /** The filters both groups, or every line, share. */
  shared: string | null
  activityLabel: string
  onChange: () => void
}) {
  let who: string
  if ('group_a' in spec) {
    who = `${spec.label_a ?? 'Group A'} vs ${spec.label_b ?? 'Group B'}`
  } else if (split !== null) {
    who = split.options.map((option) => option.label).join(', ')
  } else {
    // "Everyone": the card right under this line says from what age.
    who =
      Object.keys(prunePopulation(spec.population ?? {})).length === 0
        ? 'Everyone'
        : populationPhrase(spec.population)
  }
  const years = formatYears(spec.years)
  const when = operation !== 'trend' && spec.years.length > 1 ? `${years}, combined` : years
  return (
    <div className="chart-bar">
      <p className="chart-bar__text">
        <b>{activityName(activityLabel)}</b>
        {/* A line may end with a dot, never begin with one. */}
        {`\u00a0· ${who}${shared === null ? '' : ` (all: ${shared})`}`}
        {/* Not yet known while the first chart waits for the survey's years. */}
        {when === '' ? null : (
          <>
            {'\u00a0· '}
            <span className="chart-bar__when">{when}</span>
          </>
        )}
      </p>
      <button type="button" className="btn" aria-label="Change this chart" onClick={onChange}>
        Change
      </button>
    </div>
  )
}
