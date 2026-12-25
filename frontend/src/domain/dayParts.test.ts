/** The home page's whole day must be a whole day: every code, once. */
import { describe, expect, it } from 'vitest'

import { activitiesFixture, presetsFixture } from '../test/fixtures'
import { DAY_PARTS, REST_OF_DAY, dayPart } from './dayParts'
import { activityName } from './describe'

const parts = [...DAY_PARTS, REST_OF_DAY]

/** A part's codes: its own, or its preset's. */
function codesOf(activity: (typeof parts)[number]['activity']) {
  if (activity.preset == null) return activity
  const preset = presetsFixture.presets.find((entry) => entry.name === activity.preset)
  expect(preset, activity.preset).toBeDefined()
  return preset as { include: string[]; exclude: string[] }
}

describe('the parts of the day (review round 7)', () => {
  it('hold every activity of the survey exactly once', () => {
    const activities = activitiesFixture.activities.filter((entry) => entry.level === 3)
    expect(activities.length).toBeGreaterThan(400)
    for (const { code, name } of activities) {
      const under = (prefixes: readonly string[] | null | undefined) =>
        (prefixes ?? []).some((prefix) => code.startsWith(prefix))
      const holding = parts.filter(({ activity }) => {
        const { include, exclude } = codesOf(activity)
        return under(include) && !under(exclude)
      })
      expect(
        holding.map((part) => part.name),
        `${code} ${name}`,
      ).toHaveLength(1)
    }
  })

  it('open charts called what their bars are', () => {
    for (const { name, activity } of parts) {
      const label =
        activity.label ??
        presetsFixture.presets.find((entry) => entry.name === activity.preset)?.label
      expect(activityName(label as string)).toBe(name)
    }
  })

  it('are known by their name and exactly their codes', () => {
    const shopping = { label: 'Shopping and services', include: ['10', '09', '08', '07'] }
    expect(dayPart(shopping)?.name).toBe('Shopping and services')
    expect(dayPart({ ...shopping, label: 'Shopping' })).toBeUndefined()
    expect(dayPart({ ...shopping, include: ['07'] })).toBeUndefined()
    expect(dayPart({ ...shopping, exclude: ['0701'] })).toBeUndefined()
    expect(dayPart({ label: 'Sleeping' })).toBeUndefined()
  })
})
