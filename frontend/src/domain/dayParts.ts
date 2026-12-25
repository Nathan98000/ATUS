/**
 * The whole day in thirteen parts: the bars of the home page's chart (review
 * round 7: nothing showed how a whole day is spent). Together the parts hold
 * every activity code of the survey exactly once (a test keeps it so), so
 * their averages add up to 24 hours although each is an estimate of its own.
 *
 * Each part's codes and name are the site's, so a chart opened from a bar
 * reads as one the builder made, without a note of the codes it stands for.
 *
 * Loaded by Node through prewarm.ts: types only, nothing else is imported.
 */
import type { ActivitySelection } from '../api/types'

export interface DayPart {
  /** What its bar and its chart are called. */
  name: string
  activity: ActivitySelection
}

/** A part whose chart is called what its bar is. */
function part(name: string, include: string[], exclude?: string[]): DayPart {
  return { name, activity: { include, ...(exclude ? { exclude } : {}), label: name } }
}

/** The parts with a bar that opens their trend; the chart orders them by length. */
export const DAY_PARTS: readonly DayPart[] = [
  { name: 'Sleeping', activity: { preset: 'sleep' } },
  part('Working', ['05']),
  { name: 'Watching TV', activity: { preset: 'watching_tv' } },
  part('Chores and cooking', ['02']),
  // Watching TV (the preset's codes) is a part of its own.
  part('Other leisure and socializing', ['12'], ['120303', '120304']),
  // The survey's own spelling, so its trend is the category's (prewarm.ts).
  {
    name: 'Eating and drinking',
    activity: { include: ['11'], label: 'Eating and Drinking' },
  },
  part('Traveling', ['18']),
  // Personal care, but for sleeping.
  part('Washing, dressing and self-care', ['01'], ['0101']),
  part('Caring for others', ['03', '04']),
  part('Shopping and services', ['07', '08', '09', '10']),
  part('School and study', ['06']),
  part('Sports and exercise', ['13']),
]

/** What is left of the day: drawn last, whatever its length, and opens nothing. */
export const REST_OF_DAY = {
  ...part('Everything else', ['14', '15', '16', '50']),
  covers: 'religion, volunteering, phone calls and time the diaries leave unclear',
}

const sameCodes = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join()

/** The part a selection is, by its name and its exact codes; undefined for any other. */
export function dayPart(activity: {
  label?: string | null
  include?: readonly string[] | null
  exclude?: readonly string[] | null
}): DayPart | undefined {
  return [...DAY_PARTS, REST_OF_DAY].find(
    ({ activity: own }) =>
      own.include != null &&
      own.label === activity.label &&
      sameCodes(own.include, activity.include ?? []) &&
      sameCodes(own.exclude ?? [], activity.exclude ?? []),
  )
}
