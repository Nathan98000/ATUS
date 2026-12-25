/**
 * The home page's chart: where an average day goes, in thirteen bars that
 * add up to 24 hours (review round 7: "What do people do all day?" had no
 * answer here). Every bar is an estimate of its own — none is worked out
 * from the others — and opens its trend. Like the starter previews it is
 * read from the deployed static snapshot only (`useSnapshotAnalyses`), so a
 * home page visit never wakes the analysis service; without a snapshot
 * (development) it is not shown.
 */
import { Link } from 'react-router'

import { useSnapshotAnalyses } from '../../api/queries'
import { REST_OF_DAY } from '../../domain/dayParts'
import { interpretDay } from '../../domain/describe'
import { dayChartSpecs } from '../../domain/prewarm'
import { analysisPath } from '../../domain/urlSpec'
import { formatEstimate } from '../../utils/format'
import { SourceLine } from '../results/ChartFootnote'

const MINUTES_PER_DAY = 24 * 60
/** How many of the longest parts the answer names. */
const NAMED = 3

/** The chart's room while its figures load, so the words beside it stay put. */
export function DayChartSpace() {
  return <div className="day-chart day-chart--loading card" aria-hidden="true" />
}

export function DayChart({ years }: { years: readonly number[] }) {
  const specs = dayChartSpecs(years)
  const answers = useSnapshotAnalyses(
    'estimate',
    specs.map((spec) => spec.estimate),
  )
  if (answers.some((answer) => answer.isPending)) return <DayChartSpace />
  const bars = specs.flatMap(({ part, trend }, index) => {
    const estimate = answers[index]?.data?.estimate
    return estimate === undefined ? [] : [{ part, trend, ...estimate }]
  })
  // A day with a part missing is not a whole day.
  if (bars.length < specs.length) return null

  // Longest first; what is left of the day comes last, whatever its length.
  bars.sort(
    (a, b) =>
      Number(a.part === REST_OF_DAY) - Number(b.part === REST_OF_DAY) || b.value - a.value,
  )
  const longest = Math.max(...bars.map((bar) => bar.value))
  const total = bars.reduce((sum, bar) => sum + bar.value, 0)

  return (
    <section className="day-chart card" aria-labelledby="day-chart-heading">
      <div className="day-chart__topic">
        <h2 id="day-chart-heading">Where an average day goes</h2>
        <p>Americans age 15 and over · {Math.max(...years)}</p>
      </div>
      <p className="day-chart__lead">
        {interpretDay(bars.slice(0, NAMED).map((bar) => bar.part.name))}
      </p>
      <p className="day-chart__hint">Pick a bar to see its trend since {Math.min(...years)}.</p>
      <ol className="day-chart__bars">
        {bars.map(({ part, trend, value, unit }) => {
          const row = (
            <>
              <span className="day-chart__name">{part.name}</span>{' '}
              <span className="day-chart__bar" aria-hidden="true">
                <span style={{ width: `${(value / longest) * 100}%` }} />
              </span>
              <span className="day-chart__value">{formatEstimate(value, unit).primary}</span>
            </>
          )
          return (
            <li key={part.name}>
              {trend === null ? (
                <div className="day-chart__row day-chart__row--rest">{row}</div>
              ) : (
                <Link className="day-chart__row" to={analysisPath('trend', trend)}>
                  {row}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
      <p className="day-chart__small-print">
        Averages over everyone and every day of the week, so working counts days off and people
        without jobs. {REST_OF_DAY.name} is {REST_OF_DAY.covers}.
        {/* Said of the figures as they came, not assumed: a survey year may add a code. */}
        {Math.abs(total - MINUTES_PER_DAY) < 0.5 ? ' The bars add up to 24 hours.' : ''}
      </p>
      <SourceLine className="day-chart__small-print" />
    </section>
  )
}
