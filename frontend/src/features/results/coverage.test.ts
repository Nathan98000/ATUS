import { describe, expect, it } from 'vitest'

import type { AnalysisRequest, EstimateResponse } from '../../api/types'
import { decodeSpec } from '../../domain/urlSpec'
import { estimateSleepFixture } from '../../test/fixtures'
import { coverageNotes, type CoverageInput } from './coverage'
import { participantsLink } from './participantsLink'

function notes(
  input: Partial<Omit<CoverageInput, 'spec'>> & { spec?: Partial<AnalysisRequest> },
) {
  return coverageNotes({
    operation: 'estimate',
    activity: { include: ['0101'] },
    ...input,
    spec: { activity: { preset: 'sleep' }, years: [2025], ...input.spec } as AnalysisRequest,
  })
}

describe('coverageNotes (review round 7)', () => {
  it('never says what an activity includes (the owner’s choice)', () => {
    expect(notes({})).toEqual([])
    expect(notes({ activity: { include: ['07', '08', '09', '10'] } })).toEqual([])
  })

  it('says who children at home are, wherever a filter or a group uses them', () => {
    const children =
      "Children at home means anyone under 18 in the household, not only the person's own."
    expect(notes({ spec: { population: { has_household_children: true } } })).toEqual([
      children,
    ])
    expect(
      notes({
        operation: 'compare',
        spec: {
          group_a: { has_household_children: true },
          group_b: { has_household_children: false },
        } as never,
      }),
    ).toEqual([children])
    expect(notes({ operation: 'trend', splitBy: 'has_household_children' })).toEqual([children])
    expect(notes({ spec: { population: { sex: 'male' } } })).toEqual([])
  })

  it('says a share is a daily one, of the kind of day asked for', () => {
    const share = (input: Parameters<typeof notes>[0]) =>
      notes({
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
      activity: { include: ['180501'] },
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
