import { describe, expect, it } from 'vitest'

import type {
  AnalysisRequest,
  CompareRequest,
  CompareResponse,
  EstimateResponse,
  PopulationRequest,
  TrendResponse,
} from '../api/types'
import {
  compareChildrenFixture,
  estimatePandemicFixture,
  estimateSleepFixture,
  estimateTvFixture,
  trendLeisureFixture,
} from '../test/fixtures'
import { DAY_PARTS, REST_OF_DAY } from './dayParts'
import {
  activityLabelFromSpec,
  activityName,
  analysisTitle,
  definitionNote,
  describeDifference,
  humanize,
  interpretDay,
  interpretSplitTrend,
  interpretEstimate,
  interpretTrend,
  offeredPresets,
  peoplePhrase,
  plainActivityName,
  populationPhrase,
  resultHeading,
  splitActivityLabel,
  stripVariableJargon,
  valueLabel,
} from './describe'

describe('populationPhrase', () => {
  it('describes an empty filter as the survey universe', () => {
    expect(populationPhrase({})).toBe('Everyone age 15 and over')
    expect(populationPhrase(undefined)).toBe('Everyone age 15 and over')
  })

  it('names an open-ended age band in words, like the others (review round 4)', () => {
    expect(populationPhrase({ age_min: 65 })).toBe('Ages 65 and over')
  })
})

describe('peoplePhrase (review round 4)', () => {
  it('names the population as the people a sentence talks about', () => {
    expect(peoplePhrase({})).toBe('Americans age 15 and over')
    expect(peoplePhrase({ day_type: 'weekend' })).toBe('Americans age 15 and over')
    expect(peoplePhrase({ sex: 'female', age_min: 25, age_max: 54 })).toBe('women ages 25–54')
    expect(peoplePhrase({ age_min: 65 })).toBe('people ages 65 and over')
    expect(peoplePhrase({ sex: 'male', employment_status: 'employed' })).toBe('employed men')
    expect(peoplePhrase({ employment_status: 'not_in_labor_force' })).toBe(
      'people not in the labor force',
    )
    expect(
      peoplePhrase({ has_household_children: true, education_level: 'bachelor_or_higher' }),
    ).toBe("people with a bachelor's degree or higher and with children under 18 at home")
    expect(peoplePhrase({ has_household_children: false })).toBe(
      'people without children under 18 at home',
    )
    expect(peoplePhrase({ region: 3 })).toBe('people in the South')
  })
})

describe('plainActivityName (review round 4)', () => {
  it('spells out the survey’s abbreviations and Title Case', () => {
    expect(plainActivityName('Caring For & Helping HH Children')).toBe(
      'Caring for and helping household children',
    )
    expect(plainActivityName("Activities Related to Nonhh Children's Education")).toBe(
      "Activities related to non-household children's education",
    )
    expect(plainActivityName('HH & personal mail & messages (except e-mail)')).toBe(
      'Household and personal mail and messages (except e-mail)',
    )
    expect(plainActivityName('Shopping (Store, Telephone, Internet)')).toBe(
      'Shopping (store, telephone, internet)',
    )
    // Not "work-Related" in a hint (review round 6).
    expect(plainActivityName('Work-Related Activities')).toBe('Work-related activities')
    expect(plainActivityName('Work & Work-Related Activities')).toBe(
      'Work and work-related activities',
    )
  })

  it('gives the hardest category names plain ones, and leaves plain names alone', () => {
    expect(plainActivityName('Volunteer Activities')).toBe('Volunteering')
    expect(plainActivityName('Caring For & Helping Household (HH) Members')).toBe(
      'Caring for household members',
    )
    expect(plainActivityName('Watching TV')).toBe('Watching TV')
    expect(plainActivityName('Working (main and other jobs)')).toBe(
      'Working (main and other jobs)',
    )
    expect(activityName('Leisure and sports (BLS table A-1 definition)')).toBe(
      'Leisure and sports',
    )
  })

  it('combines dimensions in a readable order', () => {
    expect(populationPhrase({ sex: 'female', age_min: 25, age_max: 54 })).toBe(
      'Women · ages 25–54',
    )
    expect(populationPhrase({ employment_status: 'not_in_labor_force' })).toBe(
      'Not in the labor force',
    )
    // The builder's words, "Children at home" (review round 6, D10).
    expect(populationPhrase({ has_household_children: false })).toBe('Without children at home')
  })
})

describe('titles', () => {
  it('derives a title from activity, population and years', () => {
    expect(analysisTitle('estimate', estimateSleepFixture.spec as never, 'Sleeping')).toBe(
      'Sleeping — Ages 25–54 — 2025',
    )
  })

  it('uses group labels for comparisons', () => {
    const spec = {
      activity: { preset: 'sleep' },
      years: [2025],
      group_a: {},
      group_b: {},
      label_a: 'Men',
      label_b: 'Women',
    }
    expect(analysisTitle('compare', spec as never, 'Sleeping')).toBe(
      'Sleeping — Men vs Women — 2025',
    )
  })

  it("names a comparison's shared population, which restricts both groups (review round 3)", () => {
    const spec = {
      activity: { preset: 'sleep' },
      years: [2025],
      population: { age_min: 65 },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Men',
      label_b: 'Women',
    }
    expect(analysisTitle('compare', spec as never, 'Sleeping')).toBe(
      'Sleeping — Men vs Women — Ages 65 and over — 2025',
    )
    // Unset fields restrict nothing.
    const unset = { ...spec, population: { age_min: null } }
    expect(analysisTitle('compare', unset as never, 'Sleeping')).toBe(
      'Sleeping — Men vs Women — 2025',
    )
  })

  it('labels activities from spec form before results arrive', () => {
    // A preset's own name while the preset list is on its way (review round 6).
    expect(activityLabelFromSpec({ activity: { preset: 'sleep' }, years: [2025] })).toBe(
      'Sleeping',
    )
    expect(activityLabelFromSpec({ activity: { preset: 'new_preset' }, years: [2025] })).toBe(
      'New preset',
    )
    expect(
      activityLabelFromSpec({
        activity: { include: ['1203'], label: 'Relaxing' },
        years: [2025],
      }),
    ).toBe('Relaxing')
  })
})

describe('interpretEstimate', () => {
  it('describes an average without causal language', () => {
    const sentence = interpretEstimate(estimateSleepFixture)
    expect(sentence).toBe(
      'People ages 25–54 spent an estimated 8 hours 49 minutes a day sleeping in 2025, ' +
        'averaged across all days of the week.',
    )
    expect(sentence).not.toMatch(/because|causes|due to/)
  })

  it('reads as a sentence: no quotation marks, nested brackets or interpuncts (review round 4)', () => {
    for (const fixture of [estimateSleepFixture, estimateTvFixture, estimatePandemicFixture]) {
      expect(interpretEstimate(fixture)).not.toMatch(/[“”()·]/)
    }
  })

  it('describes participation as a daily rate', () => {
    const sentence = interpretEstimate(estimateTvFixture)
    expect(sentence).toContain('72.8%')
    expect(sentence).toContain('average day')
  })

  const minutes = (
    value: number,
    label: string,
    counts: { n_respondents: number; n_participants: number },
    population: Record<string, unknown> = {},
  ): EstimateResponse => ({
    ...estimateSleepFixture,
    ...counts,
    activity: { ...estimateSleepFixture.activity, label },
    estimate: { ...estimateSleepFixture.estimate, value },
    spec: { ...estimateSleepFixture.spec, population },
  })

  it('says the average includes people who did none (review round 7)', () => {
    const counts = { n_respondents: 6146, n_participants: 1270 }
    expect(interpretEstimate(minutes(13, 'Travel related to working', counts))).toBe(
      'Americans age 15 and over spent an estimated 13 minutes a day on travel related to working in 2025, averaged over everyone, including people who did none that day.',
    )
    // True of a filtered day and of a diary window too.
    expect(
      interpretEstimate(
        minutes(13, 'Travel related to working', counts, {
          day_type: 'weekday',
          diary_date_min: '2025-03-01',
        }),
      ),
    ).toBe(
      'Americans age 15 and over spent an estimated 13 minutes per weekday on travel related to working in 2025, within the selected diary period, averaged over everyone, including people who did none that day.',
    )
  })

  it('reads a time under a minute as words (review round 7)', () => {
    const counts = { n_respondents: 6146, n_participants: 11 }
    expect(interpretEstimate(minutes(0.3, 'Dancing', counts))).toBe(
      'Americans age 15 and over spent less than a minute a day dancing in 2025, averaged over everyone, including people who did none that day.',
    )
  })

  it('says of a zero that nobody surveyed did it, not that nobody does (review round 7)', () => {
    const women = { sex: 'female', age_min: 25, age_max: 34, employment_status: 'unemployed' }
    const none = (n_respondents: number, population: Record<string, unknown>) =>
      interpretEstimate(
        minutes(0, 'Volunteer Activities', { n_respondents, n_participants: 0 }, population),
      )
    expect(none(13, women)).toBe(
      'None of the 13 unemployed women ages 25–34 in the 2025 survey spent any time volunteering on their diary day, too few people to rely on.',
    )
    expect(none(7, { ...women, day_type: 'weekend' })).toBe(
      'None of the 7 unemployed women ages 25–34 in the 2025 survey whose diary day was a weekend day spent any time volunteering that day, too few people to rely on.',
    )
    expect(none(6146, {})).toBe(
      'None of the 6,146 people age 15 and over in the 2025 survey spent any time volunteering on their diary day.',
    )
    expect(none(1, women)).toBe(
      'The one person in this group in the 2025 survey spent no time volunteering on their diary day, too few people to rely on.',
    )
  })

  it('keeps "on" for a name whose first words alone are -ing words (review round 7)', () => {
    const counts = { n_respondents: 100, n_participants: 100 }
    const phrase = (label: string) =>
      /a day (.*) in 2025/.exec(interpretEstimate(minutes(30, label, counts)))?.[1]
    expect(phrase('Working and work-related activities (BLS table A-1 definition)')).toBe(
      'on work and work-related activities',
    )
    expect(phrase('Socializing, Relaxing, and Leisure')).toBe(
      'on socializing, relaxing, and leisure',
    )
    expect(phrase('Relaxing and Leisure')).toBe('on relaxing and leisure')
    expect(phrase('Waiting associated with shopping')).toBe(
      'on waiting associated with shopping',
    )
    // These are -ing words, or have an object, throughout.
    for (const label of [
      'Eating and drinking',
      'Washing, dressing and grooming oneself',
      'Participating in Sports, Exercise, and Recreation',
      'Attending Meetings, Conferences, & Training',
      'Skiing, ice skating, snowboarding',
    ]) {
      expect(phrase(label)).toMatch(/^[a-z]+ing\b/)
    }
  })

  it('handles the pandemic estimate deterministically', () => {
    expect(interpretEstimate(estimatePandemicFixture)).toContain('2020')
  })
})

describe('labels and jargon', () => {
  it('maps known values to human labels and humanizes unknown ones', () => {
    expect(valueLabel('employment_status', 'not_in_labor_force')).toBe('Not in the labor force')
    expect(valueLabel('region', 3)).toBe('South')
    // As every result says it (review round 7).
    expect(valueLabel('sex', 'female')).toBe('Women')
    expect(valueLabel('education_level', 'future_new_level')).toBe('Future new level')
    expect(humanize('participants_per_day')).toBe('Participants per day')
  })

  it('strips internal variable references from API descriptions', () => {
    expect(
      stripVariableJargon(
        'Any household child under 18 present (TRCHILDNUM > 0). Household children, not necessarily own children.',
      ),
    ).toBe(
      'Any household child under 18 present. Household children, not necessarily own children.',
    )
    expect(stripVariableJargon('Respondent sex from the ATUS household roster (TESEX).')).toBe(
      'Respondent sex from the ATUS household roster.',
    )
  })
})

describe('interpretation faithfulness (review findings)', () => {
  it('never claims "all days of the week" for day-type-filtered estimates', () => {
    const weekend = {
      ...estimateSleepFixture,
      spec: {
        ...(estimateSleepFixture.spec as Record<string, unknown>),
        population: { day_type: 'weekend' },
      },
    }
    const sentence = interpretEstimate(weekend)
    expect(sentence).toContain('per weekend day')
    expect(sentence).not.toContain('all days of the week')
  })

  it('mentions the diary window when date filters are set', () => {
    const windowed = {
      ...estimateSleepFixture,
      spec: {
        ...(estimateSleepFixture.spec as Record<string, unknown>),
        population: { diary_date_min: '2020-05-10' },
      },
    }
    expect(interpretEstimate(windowed)).toContain('within the selected diary period')
  })

  it('never uses a non-person filter as the sentence subject', () => {
    const fips = {
      ...estimateSleepFixture,
      spec: {
        ...(estimateSleepFixture.spec as Record<string, unknown>),
        population: { state_fips: '06' },
      },
    }
    const sentence = interpretEstimate(fips)
    expect(sentence).toMatch(/^People in state FIPS 06 spent/)
  })
})

describe('splitActivityLabel', () => {
  it('moves a BLS-table definition out of the name', () => {
    expect(splitActivityLabel('Leisure and sports (BLS table A-1 definition)')).toEqual({
      name: 'Leisure and sports',
      qualifier: 'As defined in BLS table A-1',
    })
  })

  it('leaves every other label alone', () => {
    expect(splitActivityLabel('Working (main and other jobs)')).toEqual({
      name: 'Working (main and other jobs)',
      qualifier: null,
    })
  })
})

describe('resultHeading', () => {
  it('says the activity, the statistic, and the rest once', () => {
    expect(resultHeading('estimate', estimateSleepFixture.spec as never, 'Sleeping')).toEqual({
      title: 'Sleeping',
      details: 'Average time per day · Ages 25–54 · 2025',
    })
  })

  it('drops a definition qualifier and says whom an unfiltered chart covers', () => {
    const heading = resultHeading(
      'trend',
      trendLeisureFixture.spec as never,
      trendLeisureFixture.activity.label,
    )
    expect(heading.title).toBe('Leisure and sports')
    expect(heading.details).toBe('Average time per day · Americans age 15 and over · 2003–2025')
  })

  it('offers one preset per name, the BLS-table one where two share it', () => {
    const presets = [
      { name: 'eating_and_drinking', label: 'Eating and drinking' },
      { name: 'eating_bls', label: 'Eating and drinking (BLS table A-1 definition)' },
      { name: 'sleep', label: 'Sleeping' },
    ]
    expect(offeredPresets(presets).map((preset) => preset.name)).toEqual([
      'eating_bls',
      'sleep',
    ])
    expect(activityName(presets[1]?.label as string)).toBe('Eating and drinking')
  })

  it('names what a split trend’s groups differ in, and the filters they share', () => {
    const spec = trendLeisureFixture.spec as never
    const heading = (by: string, label: string, shared: PopulationRequest) =>
      resultHeading('trend', spec, 'Sleeping', { by, label, shared }).details
    expect(heading('education_level', 'Education', {})).toBe(
      'Average time per day by education · Americans age 15 and over · 2003–2025',
    )
    expect(heading('sex', 'Sex', { age_min: 65 })).toBe(
      'Average time per day by sex · Ages 65 and over · 2003–2025',
    )
    // Age groups need not cover everyone aged 15 and over.
    expect(heading('age', 'Age', {})).toBe(
      'Average time per day by age · Americans · 2003–2025',
    )
  })

  it("names a comparison's groups in the title and its shared filters below", () => {
    const spec = {
      activity: { preset: 'sleep' },
      years: [2025],
      population: { age_min: 65 },
      group_a: { sex: 'male' },
      group_b: { sex: 'female' },
      label_a: 'Men',
      label_b: 'Women',
    }
    expect(resultHeading('compare', spec as never, 'Sleeping')).toMatchObject({
      title: 'Sleeping: Men vs Women',
      details: 'Average time per day · Both groups: Ages 65 and over · 2025',
    })
    expect(
      resultHeading('compare', { ...spec, population: {} } as never, 'Sleeping').details,
    ).toBe('Average time per day · Americans age 15 and over · 2025')
    const byAge = {
      ...spec,
      population: {},
      group_a: { age_max: 24 },
      group_b: { age_min: 65 },
    }
    expect(resultHeading('compare', byAge as never, 'Sleeping').details).toBe(
      'Average time per day · Americans · 2025',
    )
  })

  it('joins the built-in groups by children at home, and only those (review round 7)', () => {
    const spec = {
      activity: { preset: 'housework' },
      years: [2025],
      group_a: { has_household_children: true },
      group_b: { has_household_children: false },
      label_a: 'With children at home',
      label_b: 'Without children at home',
    }
    const title = (change: object) =>
      resultHeading('compare', { ...spec, ...change } as never, 'Housework').title
    expect(title({})).toBe('Housework: with and without children at home')
    // A link's own label stays as written (R14)…
    expect(title({ label_a: 'Parents' })).toBe('Housework: Parents vs Without children at home')
    // …and so do groups that differ in more than that.
    expect(
      title({
        group_a: { has_household_children: true, sex: 'male' },
        label_a: 'Men · with children at home',
      }),
    ).toBe('Housework: Men · with children at home vs Without children at home')
  })
})

describe('interpretTrend', () => {
  it('leads with the latest and the first year, and names no range (review round 6, D9)', () => {
    expect(interpretTrend(trendLeisureFixture)).toBe(
      'Americans age 15 and over spent 5 hours 10 minutes a day on leisure and sports in ' +
        '2025, compared with 5 hours 7 minutes in 2003.',
    )
  })

  it('names a filtered population and skips the range for two years', () => {
    const twoYears: TrendResponse = {
      ...trendLeisureFixture,
      spec: { ...trendLeisureFixture.spec, population: { sex: 'female' } },
      points: trendLeisureFixture.points.filter((point) => [2019, 2021].includes(point.year)),
    }
    expect(interpretTrend(twoYears)).toBe(
      'Women spent 5 hours 16 minutes a day on leisure and sports in 2021, compared with 5 hours 11 minutes in 2019.',
    )
  })

  it('does not compare two values that read the same (review round 7)', () => {
    const same: TrendResponse = {
      ...trendLeisureFixture,
      points: trendLeisureFixture.points.map((point) =>
        point.estimate == null
          ? point
          : {
              ...point,
              estimate: { ...point.estimate, value: point.year === 2003 ? 70.2 : 69.8 },
            },
      ),
    }
    expect(interpretTrend(same)).toBe(
      'Americans age 15 and over spent 1 hour 10 minutes a day on leisure and sports in 2025, about the same as in 2003.',
    )
    const split = [
      { label: 'Men', filters: { sex: 'male' as const }, result: same },
      { label: 'Women', filters: { sex: 'female' as const }, result: same },
    ]
    expect(interpretSplitTrend(split)).toBe(
      'In 2025, men spent 1 hour 10 minutes a day on leisure and sports and women 1 hour 10 minutes, about the same as in 2003.',
    )
  })

  it('says nothing when no year has an estimate', () => {
    const none: TrendResponse = {
      ...trendLeisureFixture,
      points: trendLeisureFixture.points.filter((point) => point.estimate == null),
    }
    expect(interpretTrend(none)).toBe('')
  })
})

describe('describeDifference', () => {
  it('names the larger group and the interval, in words', () => {
    // The fixture's difference is negative: B ("No household children") is larger.
    // The fixture's labels are its own, not the plain descriptions of the
    // groups: they only ever follow "for".
    expect(describeDifference(compareChildrenFixture)).toEqual({
      larger: 'b',
      largerName: 'No household children',
      // One data line, in the estimate's own form, its interval read from
      // the larger group's side (review round 6).
      amount: '11m more a day for No household children',
      interval: '95% confidence interval: 3m to 19m',
      includesZero: false,
      sentence:
        'In 2025, average time a day spent on household activities was 11 minutes longer for ' +
        'No household children than for Household children present.',
    })
  })

  it.each([
    ['today’s names', 'With children at home', 'Without children at home'],
    // A link shared before review round 6 (D10) still names built-in groups.
    [
      'the names before review round 6',
      'With household children',
      'Without household children',
    ],
  ])('names built-in groups as people, by %s (review round 4)', (_, labelA, labelB) => {
    const spec = {
      activity: { preset: 'household_activities_bls_table' },
      years: [2025],
      group_a: { has_household_children: true },
      group_b: { has_household_children: false },
      label_a: labelA,
      label_b: labelB,
    } as CompareRequest
    const builtIn: CompareResponse = {
      ...compareChildrenFixture,
      label_a: labelA,
      label_b: labelB,
    }
    const described = describeDifference(builtIn, spec)
    expect(described.sentence).toBe(
      'In 2025, people without children under 18 at home spent 11 minutes more a day on ' +
        'household activities than people with children under 18 at home.',
    )
    expect(described.largerName).toBe('people without children under 18 at home')
    expect(described.amount).toBe('11m more a day for people without children under 18 at home')
    expect(described.interval).toBe('95% confidence interval: 3m to 19m')
  })

  it('says there was no clear difference when the interval includes zero', () => {
    const straddling: CompareResponse = {
      ...compareChildrenFixture,
      difference: {
        ...compareChildrenFixture.difference,
        value: 0.4,
        ci_lower: -4,
        ci_upper: 4.3,
      },
    }
    const described = describeDifference(straddling)
    expect(described.includesZero).toBe(true)
    // Whole minutes: "less" and "more" already tell the ends apart.
    expect(described.interval).toBe('95% confidence interval: 4m less to 4m more')
    // The line under the bars keeps the estimate the sentence leaves out.
    expect(described.amount).toBe(
      'less than a minute more a day for Household children present',
    )
    // A link's own labels only ever follow "for" (R14).
    expect(described.sentence).toBe(
      'In 2025, average time a day spent on household activities was not clearly different ' +
        'for Household children present and for No household children.',
    )
  })

  describe('no clear difference between built-in groups (review round 7, D3 revisited)', () => {
    const sentence = (
      groupA: PopulationRequest,
      groupB: PopulationRequest,
      measure = 'average_minutes_per_day',
      shared: PopulationRequest = {},
    ) => {
      const { group_a: a, group_b: b } = compareChildrenFixture
      const group = (base: typeof a, filters: PopulationRequest) => ({
        ...base,
        activity: { ...base.activity, label: 'Volunteer Activities' },
        spec: { ...base.spec, population: { ...shared, ...filters } },
      })
      return describeDifference(
        {
          ...compareChildrenFixture,
          measure,
          label_a: populationPhrase(groupA),
          label_b: populationPhrase(groupB),
          group_a: group(a, groupA),
          group_b: group(b, groupB),
          difference: {
            ...compareChildrenFixture.difference,
            value: -0.4,
            ci_lower: -4,
            ci_upper: 3.6,
          },
        } as CompareResponse,
        {
          activity: { include: ['15'] },
          years: [2025],
          population: shared,
          group_a: groupA,
          group_b: groupB,
        } as CompareRequest,
      ).sentence
    }
    const men: PopulationRequest = { sex: 'male' }
    const women: PopulationRequest = { sex: 'female' }
    const weekday: PopulationRequest = { day_type: 'weekday' }
    const weekend: PopulationRequest = { day_type: 'weekend' }

    it('joins people with and without children at home', () => {
      expect(
        sentence({ has_household_children: true }, { has_household_children: false }),
      ).toBe(
        'In 2025, there was no clear difference in time spent volunteering between people ' +
          'with and without children under 18 at home.',
      )
      // Not where another clause comes first.
      expect(
        sentence(
          { has_household_children: true },
          { has_household_children: false },
          undefined,
          {
            education_level: 'bachelor_or_higher',
          },
        ),
      ).toContain(
        "between people with a bachelor's degree or higher and with children under 18 at home " +
          "and people with a bachelor's degree or higher and without children under 18 at home.",
      )
    })

    it.each([
      [
        'average_minutes_per_day',
        'there was no clear difference in time spent volunteering between men and women.',
      ],
      [
        'participation_rate',
        'there was no clear difference between men and women in the share who spent time volunteering on an average day.',
      ],
      [
        'average_minutes_per_participant',
        'there was no clear difference between men and women in the time spent volunteering among those who did any on a given day.',
      ],
      [
        'participants_per_day',
        'there was no clear difference between men and women in the number who spent time volunteering on an average day.',
      ],
    ])('says it of two groups of people: %s', (measure, expected) => {
      expect(sentence(men, women, measure)).toBe(`In 2025, ${expected}`)
    })

    it.each([
      [
        'average_minutes_per_day',
        'there was no clear difference in the time men spent volunteering between weekdays and weekend days.',
      ],
      [
        'participation_rate',
        'there was no clear difference between weekdays and weekend days in the share of men who spent time volunteering.',
      ],
      [
        'average_minutes_per_participant',
        'among men who spent any time volunteering, there was no clear difference between weekdays and weekend days in the time spent on it.',
      ],
      [
        'participants_per_day',
        'there was no clear difference between weekdays and weekend days in the number of men who spent time volunteering.',
      ],
    ])('says it of the same people on different days: %s', (measure, expected) => {
      expect(sentence(weekday, weekend, measure, men)).toBe(`In 2025, ${expected}`)
    })

    it('names the days both groups are restricted to, and days that differ', () => {
      expect(sentence(men, women, undefined, weekend)).toBe(
        'In 2025, there was no clear difference in time spent volunteering on weekend days ' +
          'between men and women.',
      )
      expect(sentence({ ...men, ...weekday }, { ...women, ...weekend })).toBe(
        'In 2025, there was no clear difference in time spent volunteering between men on ' +
          'weekdays and women on weekend days.',
      )
    })
  })

  it('spans both groups when the interval includes zero', () => {
    const straddling: CompareResponse = {
      ...compareChildrenFixture,
      difference: {
        ...compareChildrenFixture.difference,
        value: 2.4,
        ci_lower: -3.1,
        ci_upper: 7.9,
      },
    }
    const described = describeDifference(straddling)
    expect(described.larger).toBe('a')
    expect(described.amount).toBe('2m more a day for Household children present')
    expect(described.interval).toBe('95% confidence interval: 3m less to 8m more')
  })

  it('reads the interval from the larger group’s side when it is the second', () => {
    const second: CompareResponse = {
      ...compareChildrenFixture,
      difference: {
        ...compareChildrenFixture.difference,
        value: -208.2,
        ci_lower: -233.1,
        ci_upper: -183.6,
      },
    }
    const described = describeDifference(second)
    expect(described.amount).toBe('3h 28m more a day for No household children')
    // Not "184 to 233 minutes" beside "3 hours 28 minutes" (review round 6).
    expect(described.interval).toBe('95% confidence interval: 3h 4m to 3h 53m')
  })

  it('keeps a decimal only when both ends would read the same minute', () => {
    const narrow: CompareResponse = {
      ...compareChildrenFixture,
      difference: {
        ...compareChildrenFixture.difference,
        value: 4.1,
        ci_lower: 3.8,
        ci_upper: 4.4,
      },
    }
    expect(describeDifference(narrow).interval).toBe('95% confidence interval: 3.8m to 4.4m')
  })

  it('says when there is no difference at all, and pools years in words', () => {
    const equal: CompareResponse = {
      ...compareChildrenFixture,
      group_a: { ...compareChildrenFixture.group_a, years: [2023, 2024, 2025] },
      difference: { ...compareChildrenFixture.difference, value: 0 },
    }
    const described = describeDifference(equal)
    expect(described.larger).toBeNull()
    expect(described.amount).toBe('No difference')
    expect(described.sentence).toBe(
      'Across 2023–2025 combined, average time a day spent on household activities was the ' +
        'same for Household children present and for No household children.',
    )
  })
})

describe('definitionNote (R14)', () => {
  const presets = [{ label: 'Sleeping', include: ['0101'], exclude: [] }]
  const surveyNames = new Map([
    ['0101', 'Sleeping'],
    ['15', 'Volunteer Activities'],
    ['120303', 'Television and movies (not religious)'],
  ])

  it('says nothing when the names are the plain descriptions and the activity a preset', () => {
    expect(
      definitionNote('compare', {
        activity: { preset: 'sleep' },
        years: [2025],
        group_a: { sex: 'male' },
        group_b: { sex: 'female' },
        label_a: 'Men',
        label_b: 'Women',
      }),
    ).toBeNull()
    // A preset's canonical link: its codes under its own name.
    expect(
      definitionNote(
        'trend',
        { activity: { include: ['0101'], exclude: [], label: 'Sleeping' }, years: [2025] },
        presets,
      ),
    ).toBeNull()
  })

  it('sets names a link chose against the filters computed', () => {
    expect(
      definitionNote('compare', {
        activity: { preset: 'sleep' },
        years: [2025],
        group_a: { sex: 'male' },
        group_b: { sex: 'female' },
        label_a: 'Women',
        label_b: 'Men',
      }),
    ).toBe('Groups compared: Women (men) and Men (women).')
  })

  it('says nothing about an activity under the survey’s own name (review round 5)', () => {
    // What the builder writes for a category or an activity it lists.
    for (const [code, name] of surveyNames) {
      expect(
        definitionNote(
          'estimate',
          { activity: { include: [code], label: name }, years: [2025] },
          presets,
          surveyNames,
        ),
      ).toBeNull()
    }
    // No label: the heading names the codes, not a chosen name.
    expect(
      definitionNote(
        'estimate',
        { activity: { include: ['120303'] }, years: [2025] },
        presets,
        surveyNames,
      ),
    ).toBeNull()
  })

  it('says nothing about a part of the whole day under its name (review round 7)', () => {
    const note = (activity: AnalysisRequest['activity']) =>
      definitionNote('trend', { activity, years: [2025] }, presets, surveyNames)
    for (const { activity } of [...DAY_PARTS, REST_OF_DAY]) expect(note(activity)).toBeNull()
    // The same name on other codes, or another name on the same codes.
    expect(note({ include: ['07'], label: 'Shopping and services' })).toBe(
      '“Shopping and services” here means survey activity code 07 and the activities under it.',
    )
    expect(note({ include: ['07', '08', '09', '10'], label: 'Shopping' })).toBe(
      '“Shopping” here means survey activity codes 07, 08, 09, 10 and the activities under them.',
    )
  })

  it('names the codes behind any other activity name', () => {
    expect(
      definitionNote(
        'estimate',
        { activity: { include: ['0101'], label: 'Working' }, years: [2025] },
        presets,
        surveyNames,
      ),
    ).toBe('“Working” here means survey activity code 0101 and the activities under it.')
    expect(
      definitionNote(
        'estimate',
        {
          activity: { include: ['02', '1802'], exclude: ['020903'], label: 'Chores' },
          years: [2025],
        },
        presets,
        surveyNames,
      ),
    ).toBe(
      '“Chores” here means survey activity codes 02, 1802 and the activities under them, except 020903.',
    )
    // A survey name on codes it does not belong to is still a chosen name.
    expect(
      definitionNote(
        'estimate',
        { activity: { include: ['15'], label: 'Sleeping' }, years: [2025] },
        presets,
        surveyNames,
      ),
    ).toBe('“Sleeping” here means survey activity code 15 and the activities under it.')
  })

  it('says nothing about the activity until the survey’s names are known', () => {
    expect(
      definitionNote('estimate', {
        activity: { include: ['0101'], label: 'Working' },
        years: [2025],
      }),
    ).toBeNull()
  })
})

describe('interpretSplitTrend', () => {
  const shifted = (minutes: number): TrendResponse => ({
    ...trendLeisureFixture,
    points: trendLeisureFixture.points.map((point) =>
      point.estimate == null
        ? point
        : { ...point, estimate: { ...point.estimate, value: point.estimate.value + minutes } },
    ),
  })

  const forGroup = (result: TrendResponse, population: Record<string, unknown>) => ({
    ...result,
    spec: { ...result.spec, population },
  })

  it('names each group’s latest and first value when there are two or three (D9)', () => {
    // 2025: 309.6 minutes; 60 less is 249.6.
    expect(
      interpretSplitTrend([
        {
          label: 'Men',
          filters: { sex: 'male' },
          result: forGroup(trendLeisureFixture, { sex: 'male' }),
        },
        {
          label: 'Women',
          filters: { sex: 'female' },
          result: forGroup(shifted(-60), { sex: 'female' }),
        },
      ]),
    ).toBe(
      'In 2025, men spent 5 hours 10 minutes a day on leisure and sports and women 4 hours 10 minutes, ' +
        'compared with 5 hours 7 minutes and 4 hours 7 minutes in 2003.',
    )
  })

  it('names weekdays and weekend days as days', () => {
    expect(
      interpretSplitTrend([
        {
          label: 'Weekdays',
          filters: { day_type: 'weekday' },
          result: forGroup(trendLeisureFixture, { day_type: 'weekday' }),
        },
        {
          label: 'Weekend days',
          filters: { day_type: 'weekend' },
          result: forGroup(shifted(60), { day_type: 'weekend' }),
        },
      ]),
    ).toBe(
      'In 2025, Americans age 15 and over spent 5 hours 10 minutes per weekday on leisure and sports ' +
        'and 6 hours 10 minutes per weekend day, compared with 5 hours 7 minutes and 6 hours 7 minutes in 2003.',
    )
  })

  it('keeps a link’s own group names after "for"', () => {
    expect(
      interpretSplitTrend([
        { label: 'Men', result: trendLeisureFixture },
        { label: 'Women', result: shifted(-60) },
      ]),
    ).toBe(
      'In 2025, average time a day spent on leisure and sports was 5 hours 10 minutes for Men and ' +
        '4 hours 10 minutes for Women, compared with 5 hours 7 minutes and 4 hours 7 minutes in 2003.',
    )
  })

  it('names the highest and the lowest when there are more', () => {
    const series = [0, 30, -30, 10].map((minutes, index) => ({
      label: `Group ${index + 1}`,
      result: shifted(minutes),
    }))
    expect(interpretSplitTrend(series)).toBe(
      'In 2025, average time a day spent on leisure and sports was highest for Group 2 (5 hours 40 minutes) and lowest for Group 3 (4 hours 40 minutes).',
    )
  })
})

describe('interpretDay (review round 7)', () => {
  it('names the longest parts in order, as a sentence', () => {
    expect(interpretDay(['Sleeping', 'Working', 'Watching TV'])).toBe(
      'Sleeping, working and watching TV take up the most time.',
    )
    expect(interpretDay(['Sleeping', 'Watching TV'])).toBe(
      'Sleeping and watching TV take up the most time.',
    )
    expect(interpretDay([])).toBe('')
  })
})
