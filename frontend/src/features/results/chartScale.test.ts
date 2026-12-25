import { describe, expect, it } from 'vitest'

import type { TrendPoint } from '../../api/types'
import {
  croppedScaleStart,
  durationTicks,
  durationTicksFromZero,
  segmentPieces,
  ticksFromZero,
  yearTicks,
} from './chartScale'

describe('ticks from zero', () => {
  it('reaches at least the maximum on round steps', () => {
    expect(ticksFromZero(0.45)).toEqual([0, 0.2, 0.4, 0.6])
    expect(ticksFromZero(176)).toEqual([0, 50, 100, 150, 200])
  })

  it('steps durations like a clock', () => {
    expect(durationTicksFromZero(176)).toEqual([0, 60, 120, 180])
    expect(durationTicksFromZero(546)).toEqual([0, 120, 240, 360, 480, 600])
    expect(durationTicksFromZero(42)).toEqual([0, 10, 20, 30, 40, 50])
  })
})

describe('duration ticks inside a range', () => {
  it('steps like a clock without starting at zero', () => {
    expect(durationTicks(298, 328)).toEqual([300, 310, 320])
    // Ten-minute steps would make seven ticks: quarter hours instead.
    expect(durationTicks(500, 560)).toEqual([510, 525, 540, 555])
  })

  it('falls back to round decimals for a range under a minute', () => {
    expect(durationTicks(10.2, 10.6)).toEqual([10.2, 10.3, 10.4, 10.5, 10.6])
  })
})

describe('segmentPieces (review round 4)', () => {
  it('splits a run into full-weight pieces and dotted connectors around a partial year', () => {
    const run = [2018, 2019, 2020, 2021, 2022].map((year) => ({ year }))
    const pieces = segmentPieces(run, (year) => year === 2020)
    expect(
      pieces.map((piece) => [piece.partial, piece.points.map((point) => point.year)]),
    ).toEqual([
      [false, [2018, 2019]],
      [true, [2019, 2020, 2021]],
      [false, [2021, 2022]],
    ])
  })

  it('keeps a run without partial years whole, and draws nothing for one point', () => {
    const run = [2021, 2022, 2023].map((year) => ({ year }))
    expect(segmentPieces(run, () => false)).toEqual([{ points: run, partial: false }])
    expect(segmentPieces([{ year: 2020 }], () => true)).toEqual([])
  })
})

describe('where a trend’s scale starts (review round 7)', () => {
  const line = (unit: string, ...values: [number, number?, number?][]) => ({
    points: values.map(([value, ci_lower = null, ci_upper = null], index): TrendPoint => ({
      year: 2003 + index,
      estimate: {
        value,
        unit,
        standard_error: null,
        confidence_level: null,
        ci_lower,
        ci_upper,
      },
    })),
  })
  const DAY = 'minutes_per_day'
  const SHARE = 'proportion_of_population'

  it('is named, roughly, as the axis writes it', () => {
    // One line's scale holds its band: 508 to 548, less 12% of the 40 minutes.
    expect(croppedScaleStart([line(DAY, [514, 508, 520], [542, 536, 548])], DAY)).toBe('8h 20m')
    expect(croppedScaleStart([line(DAY, [24], [34])], DAY)).toBe('25m')
    expect(croppedScaleStart([line(SHARE, [0.728], [0.781])], SHARE)).toBe('72%')
    expect(croppedScaleStart([line(SHARE, [0.049], [0.071])], SHARE)).toBe('4.6%')
    expect(
      croppedScaleStart([line('persons_per_day', [150e6], [210e6])], 'persons_per_day'),
    ).toBe('140M')
  })

  it('uses the lines alone for a split trend, which draws no bands', () => {
    const lines = [line(DAY, [150, 20, 280]), line(DAY, [190, 60, 320])]
    expect(croppedScaleStart(lines, DAY)).toBe('2h 30m')
  })

  it('says nothing when zero is on the scale, or nothing is drawn', () => {
    expect(croppedScaleStart([line(DAY, [3, 0.5, 6], [9, 5, 13])], DAY)).toBeNull()
    expect(croppedScaleStart([line(DAY, [0.4], [0.5])], DAY)).toBeNull()
    expect(croppedScaleStart([{ points: [{ year: 2020, estimate: null }] }], DAY)).toBeNull()
  })
})

describe('year labels (review round 7)', () => {
  const span = (first: number, last: number) =>
    Array.from({ length: last - first + 1 }, (_, index) => first + index)

  it('labels round years, and always the last', () => {
    // 9px a year on a phone, 45px on a wide screen: the same labels.
    for (const yearWidth of [9, 45]) {
      expect(yearTicks(span(2003, 2025), yearWidth)).toEqual([2005, 2010, 2015, 2020, 2025])
    }
    // 2025 would touch 2026.
    expect(yearTicks(span(2003, 2026), 9)).toEqual([2005, 2010, 2015, 2020, 2026])
  })

  it('labels each year of a short trend, or every second one back from the last', () => {
    expect(yearTicks(span(2019, 2025), 40)).toEqual(span(2019, 2025))
    expect(yearTicks(span(2015, 2025), 45)).toEqual([2015, 2017, 2019, 2021, 2023, 2025])
    expect(yearTicks([2025], 40)).toEqual([2025])
  })

  it('labels the years a link picked out, round or not', () => {
    expect(yearTicks([2003, 2013, 2023], 14)).toEqual([2003, 2013, 2023])
  })

  it('labels the first year when no round one fits', () => {
    expect(yearTicks(span(2021, 2024), 20)).toEqual([2022, 2024])
    expect(yearTicks(span(2021, 2024), 13)).toEqual([2021, 2024])
  })
})
