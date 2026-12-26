/**
 * The prewarmed analyses must be byte-identical to what the UI sends: the
 * home page's starter links and the builder's own output.
 */
import { describe, expect, it } from 'vitest'

import type { AnalysisRequest, Operation } from '../api/types'
import {
  activitiesFixture,
  metaFixture,
  populationMetadataFixture,
  presetsFixture,
} from '../test/fixtures'
import {
  defaultBuilderState,
  fromRequest,
  toRequest,
  trendRequest,
  type BuilderState,
} from '../features/builder/state'
import { resolveSplit, seriesSpec } from '../features/population/compareGroups'
import { partial2020Spec } from '../features/results/partial2020'
import { stableStringify } from '../utils/stableStringify'
import {
  EARLIER_STARTERS,
  STARTER_EXAMPLES,
  dayChartSpecs,
  prewarmedAnalyses,
  splitTrendSpecs,
  type PrewarmInput,
  type SexSplit,
} from './prewarm'

/** What the page sends for a chart's spec: a trend without its interval. */
const asked = (operation: Operation, spec: AnalysisRequest) =>
  operation === 'trend' ? trendRequest(spec) : spec

const input: PrewarmInput = {
  years: metaFixture.data.years,
  presets: metaFixture.capabilities.activity_presets,
  measures: metaFixture.capabilities.measures.map((measure) => measure.name),
  weightSchemes: metaFixture.capabilities.weight_schemes.map((scheme) => scheme.name),
  tier1: activitiesFixture.activities
    .filter((activity) => activity.level === 1)
    .map((activity) => ({ code: activity.code, name: activity.name })),
}

describe('prewarmedAnalyses', () => {
  const list = prewarmedAnalyses(input)
  const holds = (operation: string, spec: unknown) =>
    list.some(
      (item) =>
        item.operation === operation && stableStringify(item.spec) === stableStringify(spec),
    )

  it('covers about 160 distinct analyses for the captured release', () => {
    expect(list).toHaveLength(157)
    const identities = new Set(
      list.map((item) => `${item.operation} ${stableStringify(item.spec)}`),
    )
    expect(identities.size).toBe(list.length)
    const counts = (prefix: string) =>
      list.filter((item) => item.name.startsWith(prefix)).length
    // Three of one request, the split one's two groups, and the earlier one.
    expect(counts('starter:')).toBe(3 + 2 + 1)
    expect(counts('starter, 2020:')).toBe(2)
    // The household starter: the others equal builder entries above (men vs
    // women is the builder's own default comparison).
    expect(counts('starter via the builder:')).toBe(1)
    expect(counts('estimate:')).toBe(9 * 4 + 18) // presets × measures, tier-1 categories
    expect(counts('trend:')).toBe(9 + 18)
    expect(counts('compare by sex:')).toBe(9 + 18)
    // 2020 alone, as a trend's partial year asks for it (review round 5:
    // 2019 under the pandemic weights is no longer the builder's to send).
    expect(counts('pandemic weights:')).toBe(9)
    // The whole day: thirteen estimates, and what the twelve bars open —
    // sleep, TV, eating and traveling are trends listed above, and the two
    // presets' 2020s too.
    expect(counts('day chart:')).toBe(13)
    expect(counts('day chart, trend:')).toBe(8)
    expect(counts('day chart, 2020:')).toBe(10)
  })

  it('holds a split starter in the bytes its page sends (review round 4)', () => {
    const years = input.years
    const starter = STARTER_EXAMPLES.find((example) => example.split !== undefined)
    const selection = starter?.split as SexSplit
    const trend = starter?.spec(years, Math.max(...years)) as AnalysisRequest
    const split = resolveSplit(populationMetadataFixture.dimensions, selection)
    expect(split).not.toBeNull()
    const preset = presetsFixture.presets.find(
      (candidate) => candidate.name === trend.activity.preset,
    )
    const groups = splitTrendSpecs(trend, selection, years)
    expect(groups.map((group) => group.key)).toEqual(['male', 'female'])
    groups.forEach((group, index) => {
      const option = split?.options[index]
      const sent = seriesSpec(trend, split as never, option as never)
      expect(stableStringify(group.spec)).toBe(stableStringify(sent))
      expect(holds('trend', sent)).toBe(true)
      // The page asks for 2020 from the trend's canonical spec, whose
      // activity is the preset's codes under its label.
      const canonical = {
        ...sent,
        activity: { include: preset?.include, exclude: preset?.exclude, label: preset?.label },
      } as AnalysisRequest
      expect(stableStringify(group.partial2020)).toBe(
        stableStringify(partial2020Spec(canonical, years, presetsFixture.presets)),
      )
      expect(holds('estimate', group.partial2020)).toBe(true)
    })
  })

  it('holds the whole day, the trends its bars open and their 2020s (review round 7)', () => {
    const years = input.years
    const specs = dayChartSpecs(years)
    expect(specs).toHaveLength(13)
    for (const { part, estimate, trend } of specs) {
      expect(estimate.years).toEqual([Math.max(...years)])
      // No bar shows an interval, so none is asked for.
      expect(estimate.variance).toBe('none')
      expect(holds('estimate', estimate), part.name).toBe(true)
      if (trend === null) {
        expect(part.name).toBe('Everything else')
        continue
      }
      expect(holds('trend', trendRequest(trend)), part.name).toBe(true)
      // As the builder sends it, so "Change this chart" is answered too.
      expect(stableStringify(toRequest(fromRequest('trend', trend, years), years))).toBe(
        stableStringify(trend),
      )
      expect(
        holds('estimate', partial2020Spec(trend, years, presetsFixture.presets)),
        part.name,
      ).toBe(true)
    }
  })

  it('holds exactly the starters’ bytes, and those of starters no longer shown', () => {
    const latest = Math.max(...input.years)
    for (const starter of [...STARTER_EXAMPLES, ...EARLIER_STARTERS]) {
      if (starter.split !== undefined) continue // asked for group by group, above
      expect(
        holds(starter.operation, asked(starter.operation, starter.spec(input.years, latest))),
        starter.question,
      ).toBe(true)
    }
    // A published link: its bytes are never rewritten.
    expect(
      holds('estimate', {
        measure: 'average_minutes_per_day',
        activity: { preset: 'sleep' },
        years: [latest],
      }),
    ).toBe(true)
  })

  it('asks for no trend’s interval, which no chart draws (the owner’s choice)', () => {
    const trends = list.filter((item) => item.operation === 'trend')
    expect(trends.length).toBeGreaterThan(0)
    for (const trend of trends) expect(trend.spec.variance, trend.name).toBe('none')
  })

  it('previews a trend starter’s 2020 from the list too (review round 7)', () => {
    for (const starter of STARTER_EXAMPLES) {
      if (starter.operation !== 'trend' || starter.split !== undefined) continue
      const spec = starter.spec(input.years, Math.max(...input.years))
      expect(holds('estimate', partial2020Spec(spec, input.years, []))).toBe(true)
    }
  })

  it('builds every other entry exactly as the analysis builder would', () => {
    const years = input.years
    const builder = (
      changes: Partial<BuilderState>,
      sent = (spec: AnalysisRequest): AnalysisRequest => spec,
    ) => stableStringify(sent(toRequest({ ...defaultBuilderState(years), ...changes }, years)))
    const bodyOf = (name: string) => {
      const item = list.find((entry) => entry.name === name)
      expect(item, name).toBeDefined()
      return stableStringify(item?.spec)
    }

    expect(bodyOf('estimate: sleep, participation_rate, 2025')).toBe(
      builder({
        operation: 'estimate',
        activity: { preset: 'sleep' },
        measure: 'participation_rate',
      }),
    )
    expect(bodyOf('trend: 12 Socializing, Relaxing, and Leisure')).toBe(
      builder(
        {
          operation: 'trend',
          activity: { include: ['12'], label: 'Socializing, Relaxing, and Leisure' },
        },
        trendRequest,
      ),
    )
    expect(bodyOf('compare by sex: watching_tv')).toBe(
      builder({
        operation: 'compare',
        activity: { preset: 'watching_tv' },
        groupA: { sex: 'male' },
        groupB: { sex: 'female' },
      }),
    )
    expect(bodyOf('pandemic weights: sleep, 2020')).toBe(
      builder({
        operation: 'estimate',
        activity: { preset: 'sleep' },
        singleYear: 2020,
      }),
    )
  })

  it('every starter re-run unchanged from the builder is prewarmed too (review round 2)', () => {
    // "Change this chart" then "Show chart" sends the builder's form of a starter
    // (every default stated). For the comparison starters that body was in
    // no snapshot: a cold start and a governor charge for a result the
    // snapshot already held, and a second share link for it.
    const years = input.years
    const latest = Math.max(...years)
    const identities = new Set(
      list.map((item) => `${item.operation} ${stableStringify(item.spec)}`),
    )
    for (const starter of STARTER_EXAMPLES) {
      if (starter.split !== undefined) continue // the builder's own form already
      const viaBuilder = toRequest(
        fromRequest(starter.operation, starter.spec(years, latest), years),
        years,
      )
      expect(
        identities.has(
          `${starter.operation} ${stableStringify(asked(starter.operation, viaBuilder))}`,
        ),
        starter.question,
      ).toBe(true)
    }
  })

  it('a full-period trend has every reported year, 2020 included', () => {
    const trend = list.find((item) => item.name === 'trend: sleep')
    expect(trend?.spec.years).toEqual(input.years)
  })

  it('skips what the release does not offer', () => {
    const smaller = prewarmedAnalyses({
      ...input,
      years: [2023, 2024],
      weightSchemes: ['multiyear'],
      measures: ['average_minutes_per_day'],
    })
    expect(smaller.some((item) => item.name.startsWith('pandemic'))).toBe(false)
    expect(smaller.some((item) => item.name.includes('participation_rate'))).toBe(false)
    expect(prewarmedAnalyses({ ...input, years: [] })).toEqual([])
    const withoutSleep = prewarmedAnalyses({
      ...input,
      presets: input.presets.filter((preset) => preset !== 'sleep'),
    })
    expect(withoutSleep.some((item) => item.name.startsWith('day chart: Sleeping'))).toBe(false)
  })
})
