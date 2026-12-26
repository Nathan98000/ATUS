/**
 * The days of 2020 the survey has diaries for (ATUS User's Guide, section
 * 9.2.1), January 1 to March 17 and May 10 to December 31, on a calendar: a
 * row per month, a square per day.
 */
import { PARTIAL_YEAR } from '../results/partial2020'
import { AboutFigure } from './AboutFigure'

const MS_PER_DAY = 24 * 60 * 60 * 1000
/** Days of the year before a date, e.g. 0 for January 1. */
const daysBefore = (month: number, day: number) =>
  (Date.UTC(PARTIAL_YEAR, month - 1, day) - Date.UTC(PARTIAL_YEAR, 0, 1)) / MS_PER_DAY

const DAYS = daysBefore(13, 1)
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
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
        aria-label="A calendar of 2020. There are diaries for January 1 to March 17 and for May 10 to December 31, and none for March 18 to May 9."
      >
        {MONTHS.map((name, index) => {
          const first = daysBefore(index + 1, 1)
          const length = daysBefore(index + 2, 1) - first
          return (
            <div key={name} className="year__month">
              <span className="year__name">{name}</span>
              {Array.from({ length }, (_, day) => (
                <span
                  key={day}
                  className={
                    first + day >= STOPPED && first + day < RESUMED
                      ? 'year__day year__day--none'
                      : 'year__day'
                  }
                />
              ))}
            </div>
          )
        })}
        <p className="year__key">
          <span>
            <span className="year__day" /> Diaries
          </span>
          <span>
            <span className="year__day year__day--none" /> No diaries, March 18 – May 9
          </span>
        </p>
      </div>
    </AboutFigure>
  )
}
