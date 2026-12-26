/**
 * The answer to a home-page starter question, on its card: a trend's shape
 * (one line, or one per group) or two groups side by side. It is read from the
 * deployed static snapshot only (`useSnapshotAnalysis`), so the home page
 * never wakes the analysis service; without a snapshot (development) or
 * until it loads, the card shows its question alone.
 */
import type { CSSProperties } from 'react'

import { useSnapshotAnalyses, useSnapshotAnalysis } from '../../api/queries'
import type {
  AnalysisRequest,
  CompareRequest,
  EstimateRequest,
  Operation,
  TrendPoint,
} from '../../api/types'
import { populationPhrase } from '../../domain/describe'
import { splitTrendSpecs, type SexSplit } from '../../domain/prewarm'
import { formatEstimate, formatYears } from '../../utils/format'
import { trendRequest } from '../builder/state'
import { PARTIAL_DASH, SERIES_DASHES, segmentPieces } from '../results/chartScale'
import { needsPartial2020, partial2020Spec, withPartial2020 } from '../results/partial2020'
import { availableSegments, SeriesKey } from '../results/TrendChart'

interface StarterPreviewProps {
  operation: Operation
  spec: AnalysisRequest
  split?: SexSplit
  /** The years the release reports. */
  years: readonly number[]
}

export function StarterPreview({ operation, spec, split, years }: StarterPreviewProps) {
  if (split !== undefined) {
    return <SplitTrendPreview spec={spec} split={split} years={years} />
  }
  if (operation === 'trend') return <TrendPreview spec={spec} years={years} />
  return operation === 'compare' ? <ComparePreview spec={spec} /> : null
}

function perDay(unit: string): string {
  return unit === 'minutes_per_day' || unit === 'minutes_per_day_of_participants'
    ? ' a day'
    : ''
}

/** Sparkline drawing box; stretched to the card's width. */
const SPARK_WIDTH = 100
const SPARK_HEIGHT = 28
/** The least the drawing's height stands for, as a share of the highest value. */
const LEAST_SPAN = 0.2

interface SparkSeries {
  points: readonly TrendPoint[]
  partialYears: readonly number[]
}

/**
 * Trends without axes, on one scale. A partial year (2020) is crossed by the
 * dotted link of the charts themselves: a gap read as a fault (review round 7).
 * With no scale to read, small changes must not fill the whole height.
 */
function Sparkline({ series }: { series: readonly SparkSeries[] }) {
  const lines = series.map(({ points, partialYears }) => ({
    segments: availableSegments(points),
    partial: (year: number) => partialYears.includes(year),
  }))
  const years = series.flatMap(({ points }) => points.map((point) => point.year))
  const firstYear = Math.min(...years)
  const yearSpan = Math.max(...years) - firstYear || 1
  const values = lines.flatMap(({ segments }) => segments.flat().map((point) => point.value))
  const high = Math.max(...values)
  const valueSpan = Math.max(high - Math.min(...values), high * LEAST_SPAN) || 1
  const low = (high + Math.min(...values) - valueSpan) / 2
  const x = (year: number) => ((year - firstYear) / yearSpan) * SPARK_WIDTH
  const y = (value: number) =>
    SPARK_HEIGHT - 2 - ((value - low) / valueSpan) * (SPARK_HEIGHT - 4)

  return (
    <svg
      className="starter-preview__spark"
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {lines.map(({ segments, partial }, index) => (
        <g key={index} className={`chart-series--${index + 1}`}>
          {segments
            .flatMap((segment) => segmentPieces(segment, partial))
            .map((piece, pieceIndex) => (
              <polyline
                key={pieceIndex}
                points={piece.points
                  .map((point) => `${x(point.year)},${y(point.value)}`)
                  .join(' ')}
                strokeDasharray={piece.partial ? PARTIAL_DASH : SERIES_DASHES[index]}
              />
            ))}
        </g>
      ))}
    </svg>
  )
}

/** A trend's first and latest estimates: what its line, without axes, runs between. */
function trendEnds(points: readonly TrendPoint[]) {
  const first = points.find((point) => point.estimate != null)
  const last = points.findLast((point) => point.estimate != null)
  return first?.estimate == null || last?.estimate == null
    ? null
    : {
        first: { year: first.year, ...first.estimate },
        last: { year: last.year, ...last.estimate },
      }
}

function TrendPreview({ spec, years }: { spec: AnalysisRequest; years: readonly number[] }) {
  const trend = useSnapshotAnalysis('trend', trendRequest(spec))
  const partialSpec = needsPartial2020(spec) ? partial2020Spec(spec, years, []) : null
  const partial = useSnapshotAnalysis('estimate', partialSpec)
  // A missing 2020 leaves a gap, but its answer is awaited: drawn once.
  if (trend.data == null || (partialSpec !== null && partial.isPending)) return null
  const series = withPartial2020(trend.data.points, partial.data ?? undefined)
  const ends = trendEnds(series.points)
  if (ends === null) return null

  return (
    <span className="starter-preview starter-preview--trend">
      <Sparkline series={[series]} />
      <span className="starter-preview__ends">
        {[ends.first, ends.last].map((end) => (
          <span key={end.year}>
            <span className="starter-preview__value">
              {formatEstimate(end.value, end.unit).primary}
            </span>{' '}
            <span className="starter-preview__caption">
              {perDay(end.unit).trim()} in {end.year}
            </span>
          </span>
        ))}
      </span>
    </span>
  )
}

function SplitTrendPreview({
  spec,
  split,
  years,
}: {
  spec: AnalysisRequest
  split: SexSplit
  years: readonly number[]
}) {
  const groups = splitTrendSpecs(spec, split, years)
  const trends = useSnapshotAnalyses(
    'trend',
    groups.map((group) => group.spec),
  )
  const partialSpecs = groups
    .map((group) => group.partial2020)
    .filter((partial): partial is EstimateRequest => partial !== null)
  const partials = useSnapshotAnalyses('estimate', partialSpecs)
  if (partials.some((partial) => partial.isPending)) return null

  const lines = groups.flatMap((group, index) => {
    const trend = trends[index]?.data
    if (trend == null) return []
    const series = withPartial2020(trend.points, partials[index]?.data ?? undefined)
    const ends = trendEnds(series.points)
    return ends === null
      ? []
      : [{ ...series, ...ends, label: populationPhrase(group.population) }]
  })
  const [group] = lines
  // Every group in the same first and latest years, or no preview.
  if (
    group === undefined ||
    lines.length < groups.length ||
    lines.some(
      (line) => line.first.year !== group.first.year || line.last.year !== group.last.year,
    )
  ) {
    return null
  }
  return (
    <span className="starter-preview starter-preview--trend">
      <Sparkline series={lines} />
      <span className="starter-preview__lines">
        <span className="starter-preview__line" aria-hidden="true">
          <span>{perDay(group.last.unit).trim()} in</span>
          <span>{group.first.year}</span>
          <span>{group.last.year}</span>
        </span>
        {lines.map((line, index) => (
          <span key={line.label} className="starter-preview__line">
            <span>
              <SeriesKey index={index} />
              {line.label}{' '}
            </span>
            {[line.first, line.last].map((end) => (
              <span key={end.year} className="starter-preview__group-value">
                {formatEstimate(end.value, end.unit).primary}
                <span className="visually-hidden">
                  {perDay(end.unit)} in {end.year}{' '}
                </span>
              </span>
            ))}
          </span>
        ))}
      </span>
    </span>
  )
}

function ComparePreview({ spec }: { spec: AnalysisRequest }) {
  const result = useSnapshotAnalysis('compare', spec as CompareRequest).data
  if (result == null) return null
  const unit = result.group_a.estimate.unit
  const groups = [
    { label: result.label_a, value: result.group_a.estimate.value, color: '--group-a' },
    { label: result.label_b, value: result.group_b.estimate.value, color: '--group-b' },
  ]
  const highest = Math.max(...groups.map((group) => group.value)) || 1
  return (
    <span className="starter-preview starter-preview--compare">
      {groups.map((group) => (
        <span
          key={group.label}
          className="starter-preview__group"
          style={{ '--bar-color': `var(${group.color})` } as CSSProperties}
        >
          <span className="starter-preview__group-label">{group.label}</span>
          <span className="starter-preview__bar" aria-hidden="true">
            <span style={{ width: `${(Math.max(0, group.value) / highest) * 100}%` }} />
          </span>
          <span className="starter-preview__group-value">
            {formatEstimate(group.value, unit).primary}
          </span>
        </span>
      ))}
      <span className="starter-preview__caption">
        {perDay(unit).trim()} in {formatYears(spec.years)}
      </span>
    </span>
  )
}
