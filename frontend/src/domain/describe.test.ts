import { describe, expect, it } from 'vitest'

import type {
  AnalysisRequest,
  CompareRequest,
  CompareResponse,
  PopulationRequest,
} from '../api/types'
import {
  compareChildrenFixture,
  estimateSleepFixture,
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
    // What the chart shows, never what it found (the owner's choice).
    expect(heading.title).toBe('Leisure and sports')
    expect(heading.details).toBe('Average time per day · Americans age 15 and over · 2003–2025')
  })

  it('names every filter a link can set, with no sentence left to name it', () => {
    const details = (population: PopulationRequest) =>
      resultHeading(
        'estimate',
        { ...estimateSleepFixture.spec, population } as never,
        'Sleeping',
      ).details
    expect(details({ sex: 'female', day_type: 'weekend' })).toBe(
      'Average time per day · Women · weekend days · 2025',
    )
    expect(details({ diary_date_min: '2020-05-10' })).toContain('From 2020-05-10')
    expect(details({ state_fips: '06' } as never)).toContain('State FIPS 06')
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

describe('describeDifference', () => {
  it('names the larger group and the interval, in words', () => {
    // The fixture's difference is negative: B ("No household children") is larger.
    // The fixture's labels are its own, not the plain descriptions of the
    // groups: they only ever follow "for".
    expect(describeDifference(compareChildrenFixture)).toEqual({
      // One data line, in the estimate's own form, its interval read from
      // the larger group's side (review round 6).
      amount: '11m more a day for No household children',
      interval: '95% confidence interval: 3m to 19m',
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
    expect(described.amount).toBe('11m more a day for people without children under 18 at home')
    expect(described.interval).toBe('95% confidence interval: 3m to 19m')
  })

  it('keeps "less" and "more" apart around zero, under a minute too', () => {
    const straddling: CompareResponse = {
      ...compareChildrenFixture,
      difference: {
        ...compareChildrenFixture.difference,
        value: 0.4,
        ci_lower: -4,
        ci_upper: 4.3,
      },
    }
    expect(describeDifference(straddling)).toEqual({
      amount: 'less than a minute more a day for Household children present',
      interval: '95% confidence interval: 4m less to 4m more',
    })
  })

  it('names built-in groups of days as days', () => {
    const { group_a: a, group_b: b } = compareChildrenFixture
    const spec = {
      activity: { preset: 'sleep' },
      years: [2025],
      group_a: { day_type: 'weekday' },
      group_b: { day_type: 'weekend' },
    } as CompareRequest
    const days = {
      ...compareChildrenFixture,
      label_a: 'Weekdays',
      label_b: 'Weekend days',
      group_a: { ...a, spec: { ...a.spec, population: { day_type: 'weekday' } } },
      group_b: { ...b, spec: { ...b.spec, population: { day_type: 'weekend' } } },
    } as CompareResponse
    expect(describeDifference(days, spec).amount).toBe('11m more a day on weekend days')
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

  it('says when there is no difference at all', () => {
    const equal: CompareResponse = {
      ...compareChildrenFixture,
      difference: { ...compareChildrenFixture.difference, value: 0 },
    }
    expect(describeDifference(equal).amount).toBe('No difference')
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
