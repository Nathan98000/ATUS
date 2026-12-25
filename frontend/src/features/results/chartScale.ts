/** Tiny presentation-scale helpers for the SVG charts (no statistics). */
import type { TrendPoint } from '../../api/types'
import { formatAxisTicks, formatClockTick } from '../../utils/format'

export interface LinearScale {
  (value: number): number
  domain: [number, number]
}

export function linearScale(domain: [number, number], range: [number, number]): LinearScale {
  const [d0, d1] = domain
  const [r0, r1] = range
  const span = d1 - d0 || 1
  const scale = ((value: number) => r0 + ((value - d0) / span) * (r1 - r0)) as LinearScale
  scale.domain = domain
  return scale
}

/** Round, human-friendly axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, targetCount = 5): number[] {
  if (min === max) {
    max = min + 1
  }
  const rawStep = (max - min) / targetCount
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const candidates = [1, 2, 2.5, 5, 10]
  const step =
    (candidates.find((candidate) => candidate * magnitude >= rawStep) ?? 10) * magnitude
  const first = Math.ceil(min / step) * step
  const ticks: number[] = []
  for (let tick = first; tick <= max + step / 1e6; tick += step) {
    ticks.push(Number(tick.toFixed(10)))
  }
  return ticks
}

/** Pads a [min, max] domain so points/bands don't touch the chart edges. */
export function padDomain(min: number, max: number, fraction = 0.12): [number, number] {
  if (min === max) {
    const pad = Math.abs(min) * fraction || 1
    return [min - pad, max + pad]
  }
  const pad = (max - min) * fraction
  return [min - pad, max + pad]
}

/**
 * The values a trend's scale runs between: one line with its confidence
 * band, or a split trend's lines (drawn without bands), with a little room
 * above and below. Null without a single estimate. It rarely includes zero:
 * from zero most trends would be a flat line, so the small print says where
 * it starts (`croppedScaleStart`).
 */
export function trendDomain(
  series: readonly { points: readonly TrendPoint[] }[],
): [number, number] | null {
  const single = series.length === 1
  const bounds = series.flatMap(({ points }) =>
    points.flatMap(({ estimate }) =>
      estimate == null
        ? []
        : single
          ? [estimate.ci_lower ?? estimate.value, estimate.ci_upper ?? estimate.value]
          : [estimate.value],
    ),
  )
  return bounds.length === 0 ? null : padDomain(Math.min(...bounds), Math.max(...bounds))
}

/**
 * Where a trend's scale starts, roughly and in the axis's own form ("8h
 * 30m", "72%"), when that is not zero; null when zero is on the scale
 * (review round 7: a 28-minute rise in sleep filled the chart, and nothing
 * said the scale starts at eight and a half hours).
 */
export function croppedScaleStart(
  series: readonly { points: readonly TrendPoint[] }[],
  unit: string,
): string | null {
  const start = trendDomain(series)?.[0] ?? 0
  if (start <= 0) return null
  const isTime = unit === 'minutes_per_day' || unit === 'minutes_per_day_of_participants'
  // To ten minutes, five or one for a duration; else to two digits.
  const step = isTime
    ? start >= 60
      ? 10
      : start >= 10
        ? 5
        : 1
    : 10 ** (Math.floor(Math.log10(start)) - 1)
  const near = Math.round(start / step) * step
  if (near === 0) return null
  return isTime ? formatClockTick(near, [near]) : (formatAxisTicks([near], unit)[0] ?? null)
}

/** Round ticks from zero up to at least `max` (bar charts start at zero). */
export function ticksFromZero(max: number, targetCount = 4): number[] {
  const ticks = niceTicks(0, max, targetCount)
  const last = ticks[ticks.length - 1] ?? 0
  const step = (ticks[1] ?? 1) - (ticks[0] ?? 0)
  if (last < max) ticks.push(Number((last + step).toFixed(10)))
  return ticks
}

/** Durations read best on clock-like steps (15 min, 30 min, 1 h, 2 h…). */
const DURATION_STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 90, 120, 180, 240, 360, 480, 720]

/** Ticks in minutes from zero up to at least `max`, on clock-like steps. */
export function durationTicksFromZero(max: number, maxCount = 5): number[] {
  const target = Math.max(max, 1)
  const step =
    DURATION_STEPS.find((candidate) => Math.ceil(target / candidate) <= maxCount) ??
    Math.ceil(target / maxCount / 60) * 60
  const count = Math.ceil(target / step)
  return Array.from({ length: count + 1 }, (_, index) => index * step)
}

/**
 * Ticks in minutes inside [min, max] on clock-like steps (5h, 5h 10m, 5h
 * 20m…), for a line chart's axis that does not start at zero. Falls back to
 * `niceTicks` when the range is too narrow for two whole-minute ticks.
 */
export function durationTicks(min: number, max: number, maxCount = 5): number[] {
  const step = DURATION_STEPS.find(
    (candidate) => Math.floor(max / candidate) - Math.ceil(min / candidate) + 1 <= maxCount,
  )
  if (step !== undefined) {
    const ticks: number[] = []
    for (let tick = Math.ceil(min / step) * step; tick <= max; tick += step) ticks.push(tick)
    if (ticks.length >= 2) return ticks
  }
  return niceTicks(min, max, maxCount)
}

/** Room a year label needs on the x axis: its own width and a gap. */
const YEAR_LABEL_ROOM = 36
/** A longer axis labels no more years than this. */
const MAX_YEAR_LABELS = 8
/**
 * The last round year stays at least this share of a step before the last
 * year, which is always labeled (review round 6: "2021 2025" touched on a
 * phone).
 */
const LAST_LABEL_GAP = 0.75

/**
 * The years a trend's axis labels: each one where they fit, else round ones
 * (2005, 2010, 2015…; review round 7: "2003, 2009, 2015, 2025") or, over a
 * few years, every second one back from the last. The last year is always
 * labeled. `yearWidth` is one year's width on the axis.
 */
export function yearTicks(years: readonly number[], yearWidth: number): number[] {
  const first = years[0]
  const last = years[years.length - 1]
  if (first === undefined || last === undefined) return []
  const fits = (gap: number) => gap * yearWidth >= YEAR_LABEL_ROOM
  if (
    years.length <= MAX_YEAR_LABELS &&
    years.every((year, index) => index === 0 || fits(year - (years[index - 1] as number)))
  ) {
    return [...years]
  }
  const step =
    [2, 5, 10].find(
      (candidate) => fits(candidate) && (last - first) / candidate <= MAX_YEAR_LABELS,
    ) ?? 20
  const anchor = step === 2 ? last % 2 : 0
  const ticks = years.filter(
    (year) => year === last || (year % step === anchor && last - year >= step * LAST_LABEL_GAP),
  )
  // Few enough round years that only the last is labeled: the first one too.
  return ticks.length === 1 && fits(last - first) ? [first, last] : ticks
}

/**
 * Each line's dash pattern, in series order, so identity never rests on
 * colour alone (the colours are `--series-1`…`--series-6`). None is dotted:
 * dots lead to and from a partial year (review round 7).
 */
export const SERIES_DASHES = ['none', '7 5', '14 4', '10 4 2 4', '14 4 2 4 2 4', '4 5']
/** The dotted connector to and from a partial-year point, in any series. */
export const PARTIAL_DASH = '1 5'

/**
 * A run of a trend's points as lines: full-weight pieces between full-year
 * points, and a dotted connector for each step to or from a partial-year
 * point, so the line never presents 2020 as an ordinary year (review round
 * 4). Each piece shares its end points with its neighbours.
 */
export function segmentPieces<P extends { year: number }>(
  segment: readonly P[],
  isPartial: (year: number) => boolean,
): { points: P[]; partial: boolean }[] {
  const pieces: { points: P[]; partial: boolean }[] = []
  for (let index = 0; index < segment.length - 1; index += 1) {
    const from = segment[index] as P
    const to = segment[index + 1] as P
    const partial = isPartial(from.year) || isPartial(to.year)
    const current = pieces[pieces.length - 1]
    if (current && current.partial === partial) current.points.push(to)
    else pieces.push({ points: [from, to], partial })
  }
  return pieces
}
