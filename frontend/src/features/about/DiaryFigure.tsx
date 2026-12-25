/**
 * One diary, as the survey takes it down and as the site adds it up: a row
 * per activity, its stretches of the day on a line from 4 a.m. to 4 a.m., and
 * their total. The day is invented, and the figure says so.
 */
import type { CSSProperties } from 'react'

import type { ActivitySelection } from '../../api/types'
import { formatEstimate } from '../../utils/format'
import { ActivityIcon } from '../activities/ActivityIcon'
import { AboutFigure } from './AboutFigure'

interface DiaryRow {
  name: string
  activity: ActivitySelection
  /** From and to, in hours after 4 a.m. */
  stretches: readonly (readonly [number, number])[]
}

/** Every hour of the day is in exactly one row (tested). */
export const DIARY: readonly DiaryRow[] = [
  {
    name: 'Sleeping',
    activity: { preset: 'sleep' },
    stretches: [
      [0, 3],
      [18.5, 24],
    ],
  },
  {
    name: 'Eating',
    activity: { preset: 'eating_and_drinking_bls_table' },
    stretches: [
      [3, 3.5],
      [8, 8.5],
      [15, 15.5],
    ],
  },
  {
    name: 'Traveling',
    activity: { include: ['18'] },
    stretches: [
      [3.5, 4],
      [12.5, 13],
    ],
  },
  {
    name: 'Working',
    activity: { preset: 'work_main_and_other_jobs' },
    stretches: [
      [4, 8],
      [8.5, 12.5],
    ],
  },
  { name: 'Exercising', activity: { include: ['13'] }, stretches: [[13, 14]] },
  { name: 'Housework', activity: { preset: 'housework' }, stretches: [[14, 15]] },
  { name: 'Watching TV', activity: { preset: 'watching_tv' }, stretches: [[15.5, 18.5]] },
]

const HOURS = 24
const HOUR_MARKS = ['4 a.m.', '10 a.m.', '4 p.m.', '10 p.m.', '4 a.m.']

export function DiaryFigure() {
  return (
    <AboutFigure
      title="One person’s diary, added up"
      note="An invented day. Real diaries usually list more activities."
    >
      <ul className="diary">
        {DIARY.map(({ name, activity, stretches }) => {
          const hours = stretches.reduce((sum, [from, to]) => sum + to - from, 0)
          return (
            <li key={name} className="diary__row">
              <span className="diary__name">
                <ActivityIcon activity={activity} className="diary__icon" />
                {name}
              </span>{' '}
              <span className="diary__track" aria-hidden="true">
                {stretches.map(([from, to]) => (
                  <span
                    key={from}
                    style={
                      {
                        '--from': from / HOURS,
                        '--share': (to - from) / HOURS,
                      } as CSSProperties
                    }
                  />
                ))}
              </span>
              <span className="diary__total">
                {formatEstimate(hours * 60, 'minutes_per_day').primary}
              </span>
            </li>
          )
        })}
      </ul>
      <div className="diary__hours" aria-hidden="true">
        {HOUR_MARKS.map((mark, index) => (
          <span key={index}>{mark}</span>
        ))}
      </div>
    </AboutFigure>
  )
}
