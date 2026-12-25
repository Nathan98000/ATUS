import { describe, expect, it } from 'vitest'

import type { ActivitySelection } from '../../api/types'
import { DAY_PARTS, REST_OF_DAY } from '../../domain/dayParts'
import { activitiesFixture, presetsFixture } from '../../test/fixtures'
import { activityContents, midSentence } from './contents'

const entries = activitiesFixture.activities
const contents = (selection: ActivitySelection) =>
  activityContents(selection, entries, presetsFixture.presets)

/** The survey's own activities under some codes, counted without the module. */
const surveyCount = (...codes: string[]) =>
  entries.filter((entry) => entry.level === 3 && codes.some((c) => entry.code.startsWith(c)))
    .length

describe('activityContents', () => {
  it('lists every activity of a group, by plain names, its catch-all last as "Other"', () => {
    expect(contents({ preset: 'housework' })).toEqual({
      count: 5,
      groups: [
        {
          code: '0201',
          name: 'Housework',
          activities: [
            'Interior cleaning',
            'Laundry',
            'Sewing, repairing, and maintaining textiles',
            'Storing interior household items, inc. food',
            'Other',
          ],
        },
      ],
    })
  })

  it('counts a selection’s activities as the survey’s list has them', () => {
    const leisure = contents({ preset: 'leisure_and_sports_bls_table' })
    expect(leisure?.count).toBe(surveyCount('12', '13', '1812', '1813'))
    // The trips for them are part of it, and are named.
    expect(leisure?.groups.at(-1)?.name).toBe(
      'Travel related to sports, exercise, and recreation',
    )
  })

  it('lists no activity twice and leaves none out: the whole day’s parts', () => {
    const parts = [...DAY_PARTS, REST_OF_DAY].map((part) => contents(part.activity))
    const lines = (part: (typeof parts)[number]) =>
      part?.groups.reduce((sum, group) => sum + Math.max(1, group.activities.length), 0)
    for (const part of parts) expect(lines(part)).toBe(part?.count)
    expect(parts.reduce((sum, part) => sum + (part?.count ?? 0), 0)).toBe(surveyCount(''))
  })

  it('leaves out what a selection excludes', () => {
    const household = contents({ preset: 'household_activities_bls_table' })
    const management = household?.groups.find((group) => group.code === '0209')
    expect(management?.activities).toContain('Financial management')
    expect(management?.activities.join()).not.toMatch(/mail/)
  })

  it('names a group that is one catch-all by what it is a catch-all of', () => {
    const last = (code: string) => contents({ include: [code] })?.groups.at(-1)
    expect(last('02')).toEqual({
      code: '0299',
      name: 'Other household activities',
      activities: [],
    })
    // The survey's own name for this group is another category's.
    expect(last('03')?.name).toBe('Other caring for and helping household members')
  })

  it('has nothing to list for a single activity, or a preset that is not here', () => {
    expect(contents({ include: ['020102'], label: 'Laundry' })).toBeNull()
    expect(contents({ preset: 'unheard_of' })).toBeNull()
    expect(activityContents({ preset: 'sleep' }, entries, [])).toBeNull()
  })
})

describe('midSentence', () => {
  it('keeps an abbreviation’s capitals', () => {
    expect(midSentence('Household activities')).toBe('household activities')
    expect(midSentence('TV and movies')).toBe('TV and movies')
  })
})
