import { describe, expect, it } from 'vitest'

import {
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
