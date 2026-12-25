import { describe, expect, it } from 'vitest'

import type { AnalysisRequest, EstimateResponse } from '../../api/types'
import { decodeSpec } from '../../domain/urlSpec'
import { activitiesFixture, estimateSleepFixture } from '../../test/fixtures'
import { buildLexiconIndex } from '../activities/lexicon'
import { coverageNotes, type CoverageInput } from './coverage'
import { participantsLink } from './participantsLink'

const index = buildLexiconIndex(activitiesFixture.activities)

function notes(
  input: Partial<Omit<CoverageInput, 'spec'>> & { spec?: Partial<AnalysisRequest> },
) {
  return coverageNotes({
    operation: 'estimate',
    activity: { label: 'Sleeping', include: ['0101'], exclude: [] },
    builtInName: true,
    index,
    ...input,
    spec: { activity: { preset: 'sleep' }, years: [2025], ...input.spec } as AnalysisRequest,
  })
}

describe('coverageNotes (review round 7)', () => {
  it('says what else an activity includes', () => {
    expect(notes({})).toEqual(['“Sleeping” includes sleeplessness.'])
    // Two names of a long list, so a phone's small print stays short.
    const [volunteering] = notes({
      activity: { label: 'Volunteer Activities', include: ['15'], exclude: [] },
    })
    expect(volunteering).toMatch(/^“Volunteering” includes [^;]+; [^;]+; and \d+ more\.$/)
  })

  it('says nothing for a single activity, a link’s own name, or before the list is known', () => {
    const dancing = { label: 'Dancing', include: ['130109'], exclude: [] }
    expect(notes({ activity: dancing })).toEqual([])
    expect(notes({ builtInName: false })).toEqual([])
    expect(notes({ index: null })).toEqual([])
  })

  it('says in words what a part of the whole day joins or leaves out', () => {
    const shopping = {
      label: 'Shopping and services',
      include: ['07', '08', '09', '10'],
      exclude: [],
    }
    const covers =
      '“Shopping and services” covers shopping, professional and personal services, ' +
      'household services, and government services and civic duties.'
    // Before the survey's list is known too: the words are the site's.
    for (const list of [index, null]) {
      expect(notes({ activity: shopping, index: list })).toEqual([covers])
    }
    expect(
      notes({
        activity: {
          label: 'Other leisure and socializing',
          include: ['12'],
          exclude: ['120303', '120304'],
        },
      }),
    ).toEqual([
      '“Other leisure and socializing” covers everything the survey counts as socializing, ' +
        'relaxing and leisure, except watching TV.',
    ])
    // One category of the survey's own: its list says it well.
    expect(notes({ activity: { label: 'Working', include: ['05'], exclude: [] } })[0]).toMatch(
      /^“Working” includes work-related activities; /,
    )
    // The same name on other codes is a link's own (definitionNote).
    expect(notes({ activity: { ...shopping, include: ['07'] }, builtInName: false })).toEqual(
      [],
    )
  })

  it('says who children at home are, wherever a filter or a group uses them', () => {
    const children =
      "Children at home means anyone under 18 in the household, not only the person's own."
    const base = { index: null }
    expect(notes({ ...base, spec: { population: { has_household_children: true } } })).toEqual([
      children,
    ])
    expect(
      notes({
        ...base,
        operation: 'compare',
        spec: {
          group_a: { has_household_children: true },
          group_b: { has_household_children: false },
        } as never,
      }),
    ).toEqual([children])
    expect(notes({ ...base, operation: 'trend', splitBy: 'has_household_children' })).toEqual([
      children,
    ])
    expect(notes({ ...base, spec: { population: { sex: 'male' } } })).toEqual([])
  })

  it('says a share is a daily one, of the kind of day asked for', () => {
    const share = (input: Parameters<typeof notes>[0]) =>
      notes({
        index: null,
        ...input,
        spec: { ...input.spec, measure: 'participation_rate' },
      })
    expect(share({})).toEqual([
      'This is the share on an average day, not the share who ever do it.',
    ])
    expect(
      share({ operation: 'trend', spec: { population: { day_type: 'weekend' } } }),
    ).toEqual([
      'Each figure is the share on an average weekend day, not the share who ever do it.',
    ])
    expect(share({ operation: 'trend', splitBy: 'day_type' })).toEqual([
      'Each figure is the share on a single day, not the share who ever do it.',
    ])
  })

  it('says commuting among those who do it is the whole day’s', () => {
    const commuting = {
      index: null,
      activity: { label: 'Travel related to working', include: ['180501'], exclude: [] },
    }
    expect(
      notes({ ...commuting, spec: { measure: 'average_minutes_per_participant' } }),
    ).toEqual(["This is the whole day's travel, there and back."])
    expect(notes({ ...commuting, spec: { measure: 'average_minutes_per_day' } })).toEqual([])
  })
})

describe('participantsLink (review round 7)', () => {
  const spec: AnalysisRequest = {
    activity: { include: ['180501'], label: 'Travel related to working' },
    years: [2025],
    measure: 'average_minutes_per_day',
    population: { sex: 'female' },
  }
  const result = (n_participants: number, measure = 'average_minutes_per_day') =>
    ({
      ...estimateSleepFixture,
      measure,
      n_respondents: 6146,
      n_participants,
    }) as EstimateResponse

  it('opens the same analysis among only the people who did it, when most did not', () => {
    const path = participantsLink(spec, result(1270)) ?? ''
    expect(path).toMatch(/^\/analysis\/estimate\?spec=/)
    const linked = decodeSpec(
      new URL(path, 'http://x').searchParams.get('spec') ?? '',
      'estimate',
    )
    expect(linked).toMatchObject({ ...spec, measure: 'average_minutes_per_participant' })
  })

  it('is not offered when half or more did it, when nobody did, or for another measure', () => {
    expect(participantsLink(spec, result(3073))).toBeNull()
    expect(participantsLink(spec, result(0))).toBeNull()
    expect(participantsLink(spec, result(1270, 'participation_rate'))).toBeNull()
  })
})
