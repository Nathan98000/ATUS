/**
 * Which day of the week people are asked about: why an average of the diaries
 * as they come would be wrong. The shares are the survey's own design (ATUS
 * User's Guide, section 3.5), not estimates.
 */
import type { CSSProperties } from 'react'

import { AboutFigure } from './AboutFigure'

/** Percent of the sample assigned to each day. */
export const SAMPLE_BY_DAY: readonly { day: string; percent: number }[] = [
  { day: 'Mon', percent: 10 },
  { day: 'Tue', percent: 10 },
  { day: 'Wed', percent: 10 },
  { day: 'Thu', percent: 10 },
  { day: 'Fri', percent: 10 },
  { day: 'Sat', percent: 25 },
  { day: 'Sun', percent: 25 },
]

const HIGHEST = Math.max(...SAMPLE_BY_DAY.map(({ percent }) => percent))
const EVEN = 100 / SAMPLE_BY_DAY.length

export function WeekFigure() {
  return (
    <AboutFigure
      title="Half of the diaries are about a weekend day"
      note={
        <>
          Share of the sample assigned to each day of the week. Source: ATUS User’s Guide,
          section 3.5.
        </>
      }
    >
      <div
        className="week"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label="Each weekday is assigned 10% of the sample; Saturday and Sunday are assigned 25% each. An even share would be one day in seven."
        style={{ '--even': EVEN / HIGHEST } as CSSProperties}
      >
        <div className="week__bars">
          {SAMPLE_BY_DAY.map(({ day, percent }) => (
            <span
              key={day}
              className={percent > EVEN ? 'week__bar week__bar--more' : 'week__bar'}
              style={{ '--share': percent / HIGHEST } as CSSProperties}
            >
              <span className="week__value">{percent}%</span>
            </span>
          ))}
          <span className="week__even">
            <span>Even share: 1 day in 7</span>
          </span>
        </div>
        <div className="week__days">
          {SAMPLE_BY_DAY.map(({ day }) => (
            <span key={day}>{day}</span>
          ))}
        </div>
      </div>
    </AboutFigure>
  )
}
