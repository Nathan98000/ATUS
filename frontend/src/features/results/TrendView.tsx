/**
 * Trend result: the chart, the result's notes and the small print, under the
 * card's title. A visually hidden table gives screen readers every
 * year's value. A trend split by group (`SplitTrendView`) draws one line per
 * group. 2020, which the multi-year weights cannot estimate, comes from its
 * partial-year estimate when the page has one (`partial2020.ts`): a hollow
 * point with a note; a year with no estimate at all stays a labeled gap.
 */
import type { EstimateResponse, TrendPoint, TrendResponse } from '../../api/types'
import { WarningBanner } from '../../components/WarningBanner'
import { measureName } from '../../domain/describe'
import {
  fewDiariesTrendNote,
  presentUnavailableReason,
  type SurveyCounts,
} from '../../domain/notes'
import {
  confidenceIntervalName,
  formatEstimate,
  formatReadableInterval,
  unitLabel,
} from '../../utils/format'
import { ChartFootnote } from './ChartFootnote'
import { PARTIAL_YEAR, withPartial2020 } from './partial2020'
import { TrendChart } from './TrendChart'

/** The small print for a 2020 drawn from its partial-year estimate, in the owner's words. */
function PartialNote() {
  return (
    <span data-testid="partial-note">
      <span className="chart-key__swatch chart-key__swatch--partial" aria-hidden="true" />
      {PARTIAL_YEAR} (hollow point) data was not collected for the full year
    </span>
  )
}

/** Why a year has no estimate, in the small print. */
function GapNote({ point }: { point: TrendPoint }) {
  return (
    <span data-testid="gap-note">
      <b>No data for {point.year}:</b> {presentUnavailableReason(point.unavailable_reason)}
    </span>
  )
}

/** The counts behind a point the chart draws, or null for a year with none. */
function surveyCounts(point: TrendPoint): SurveyCounts | null {
  return point.estimate != null && point.n_respondents != null
    ? { n_respondents: point.n_respondents, n_participants: point.n_participants }
    : null
}

function yearHeader(year: number, partialYears: readonly number[]): string {
  return partialYears.includes(year) ? `${year} (partial year)` : String(year)
}

export function TrendView({
  result,
  partial2020,
  note,
  coverage,
}: {
  result: TrendResponse
  /** 2020 alone under the pandemic weights, when the trend's weights have none. */
  partial2020?: EstimateResponse
  /** What a link's own labels stand for (`definitionNote`), if anything. */
  note?: string | null
  /** What the group and the statistic cover (`coverageNotes`). */
  coverage?: readonly string[]
}) {
  const { points, partialYears } = withPartial2020(result.points, partial2020)
  const firstEstimate = points.find((point) => point.estimate != null)?.estimate
  const unit = firstEstimate?.unit ?? 'minutes_per_day'
  const unavailable = points.filter((point) => point.estimate == null)
  const measureLabel = measureName(result.measure)
  const hasBand = points.some((point) => point.estimate?.ci_lower != null)
  const few = fewDiariesTrendNote(result.points.map(surveyCounts), result.measure, hasBand)
  const lines = [{ label: measureLabel, points, partialYears }]

  return (
    <>
      <TrendChart series={lines} unit={unit} measureLabel={measureLabel} />
      <WarningBanner warnings={result.warnings} notes={few === null ? [] : [few]} />
      <ChartFootnote
        range={
          hasBand ? { mark: 'band', level: firstEstimate?.confidence_level ?? null } : undefined
        }
        notes={[
          ...(partialYears.length > 0 ? [<PartialNote key="partial" />] : []),
          ...unavailable.map((point) => <GapNote key={point.year} point={point} />),
          ...(note != null ? [note] : []),
        ]}
        coverage={coverage}
      />
      {/* Hidden by its wrapper: a table ignores the 1px width, and would
            widen the page on a phone. */}
      <div className="visually-hidden">
        <table>
          <caption>
            {measureLabel} by year ({unitLabel(unit)})
          </caption>
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col">Estimate</th>
              <th scope="col">
                {confidenceIntervalName(firstEstimate?.confidence_level, true)}
              </th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.year}>
                <th scope="row">{yearHeader(point.year, partialYears)}</th>
                {point.estimate == null ? (
                  <td colSpan={2}>
                    No data. {presentUnavailableReason(point.unavailable_reason)}
                  </td>
                ) : (
                  <>
                    <td>{formatEstimate(point.estimate.value, unit).primary}</td>
                    <td>
                      {point.estimate.ci_lower != null && point.estimate.ci_upper != null
                        ? formatReadableInterval(
                            point.estimate.ci_lower,
                            point.estimate.ci_upper,
                            unit,
                          )
                        : '—'}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** One group's line of a split trend: its name and its own trend. */
export interface SplitSeries {
  label: string
  result: TrendResponse
  /** The group's 2020 under the pandemic weights, when its trend has none. */
  partial2020?: EstimateResponse
}

export function SplitTrendView({
  series,
  legendTitle,
  note,
  coverage,
}: {
  series: readonly SplitSeries[]
  /** What the groups differ in, e.g. "Sex". */
  legendTitle: string
  note?: string | null
  /** What the groups and the statistic cover (`coverageNotes`). */
  coverage?: readonly string[]
}) {
  const first = series[0]?.result
  if (first === undefined) return null
  const lines = series.map(({ label, result, partial2020 }) => ({
    label,
    ...withPartial2020(result.points, partial2020),
  }))
  const unit =
    lines.flatMap((line) => line.points).find((point) => point.estimate != null)?.estimate
      ?.unit ?? 'minutes_per_day'
  const measureLabel = measureName(first.measure)
  const years = first.points.map((point) => point.year)
  const partialYears = [...new Set(lines.flatMap((line) => line.partialYears))]
  // A year no group has an estimate for is the chart's gap; say why once.
  const gaps = years.flatMap((year) => {
    const points = lines.map((line) => line.points.find((point) => point.year === year))
    const point = points[0]
    return point && points.every((candidate) => candidate?.estimate == null) ? [point] : []
  })
  const warnings = [...new Set(series.flatMap(({ result }) => result.warnings))]
  const few = fewDiariesTrendNote(
    series.flatMap(({ result }) => result.points.map(surveyCounts)),
    first.measure,
    false,
  )

  return (
    <>
      <TrendChart
        series={lines}
        unit={unit}
        measureLabel={measureLabel}
        legendTitle={legendTitle}
      />
      <WarningBanner warnings={warnings} notes={few === null ? [] : [few]} />
      <ChartFootnote
        notes={[
          ...(partialYears.length > 0 ? [<PartialNote key="partial" />] : []),
          ...gaps.map((point) => <GapNote key={point.year} point={point} />),
          ...(note != null ? [note] : []),
        ]}
        coverage={coverage}
      />
      <div className="visually-hidden">
        <table>
          <caption>
            {measureLabel} by year and {legendTitle.toLowerCase()} ({unitLabel(unit)})
          </caption>
          <thead>
            <tr>
              <th scope="col">Year</th>
              {lines.map(({ label }) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {years.map((year) => (
              <tr key={year}>
                <th scope="row">{yearHeader(year, partialYears)}</th>
                {lines.map(({ label, points }) => {
                  const estimate = points.find((point) => point.year === year)?.estimate
                  return (
                    <td key={label}>
                      {estimate != null
                        ? formatEstimate(estimate.value, unit).primary
                        : 'No data'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
