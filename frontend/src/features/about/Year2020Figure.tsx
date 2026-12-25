/**
 * The days of 2020 the survey has diaries for (ATUS User's Guide, section
 * 9.2.1): January 1 to March 17 and May 10 to December 31.
 */
import type { CSSProperties } from 'react'

import { PARTIAL_YEAR } from '../results/partial2020'
import { AboutFigure } from './AboutFigure'

const MS_PER_DAY = 24 * 60 * 60 * 1000
/** Days of the year before a date, e.g. 0 for January 1. */
const daysBefore = (month: number, day: number) =>
  (Date.UTC(PARTIAL_YEAR, month - 1, day) - Date.UTC(PARTIAL_YEAR, 0, 1)) / MS_PER_DAY

const DAYS = daysBefore(13, 1)
const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
/** The first day without diaries, and the first with them again. */
const STOPPED = daysBefore(3, 18)
const RESUMED = daysBefore(5, 10)
export const MISSING_DAYS = RESUMED - STOPPED
export const COLLECTED_DAYS = DAYS - MISSING_DAYS

export function Year2020Figure() {
  return (
    <AboutFigure
      title={`${COLLECTED_DAYS} of ${DAYS} days`}
      note={<>The days of 2020 with diaries. Source: ATUS User’s Guide, section 9.2.1.</>}
    >
      <div
        className="year"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label="The year 2020 as a bar. There are diaries for January 1 to March 17 and for May 10 to December 31, and none for March 18 to May 9."
        style={
          {
            '--from': STOPPED / DAYS,
            '--share': MISSING_DAYS / DAYS,
          } as CSSProperties
        }
      >
        <p className="year__gap-label">
          No diaries
          <br />
          March 18 – May 9
        </p>
        <div className="year__bar">
          <span className="year__gap" />
        </div>
        <div className="year__months">
          {MONTHS.map((month, index) => (
            <span
              key={index}
              style={{ flexGrow: daysBefore(index + 2, 1) - daysBefore(index + 1, 1) }}
            >
              {month}
            </span>
          ))}
        </div>
      </div>
    </AboutFigure>
  )
}
