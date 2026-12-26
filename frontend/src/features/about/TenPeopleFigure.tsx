/**
 * The site's statistics worked out on the same ten people, four of whom read
 * on their diary day: a row each, one under the other, so that who is counted
 * is what differs. Invented, and the figure says so.
 */
import { formatEstimate } from '../../utils/format'
import { measureName } from '../../domain/describe'
import { AboutFigure } from './AboutFigure'

/** Minutes each person read. */
export const READING: readonly number[] = [30, 60, 90, 120, 0, 0, 0, 0, 0, 0]

const readers = READING.filter((minutes) => minutes > 0).length
const total = READING.reduce((sum, minutes) => sum + minutes, 0)

interface Panel {
  measure: string
  /** Whether the people who did not read are in the average. */
  everyone: boolean
  sum: string
  answer: string
}

export const PANELS: readonly Panel[] = [
  {
    measure: 'average_minutes_per_day',
    everyone: true,
    sum: `${total / 60} hours ÷ all ${READING.length} people`,
    answer: formatEstimate(total / READING.length, 'minutes_per_day').primary,
  },
  {
    measure: 'average_minutes_per_participant',
    everyone: false,
    sum: `${total / 60} hours ÷ the ${readers} who read`,
    answer: formatEstimate(total / readers, 'minutes_per_day_of_participants').primary,
  },
  {
    measure: 'participation_rate',
    everyone: true,
    sum: `${readers} of ${READING.length} people read that day`,
    answer: `${(readers / READING.length) * 100}%`,
  },
]

function Person({ state }: { state: 'did' | 'did-not' | 'left-out' }) {
  return (
    <svg className={`person person--${state}`} viewBox="0 0 16 30">
      <circle cx="8" cy="5.5" r="4" />
      <path d="M2 28.5V17a6 6 0 0 1 12 0v11.5z" />
    </svg>
  )
}

export function TenPeopleFigure() {
  return (
    <AboutFigure
      title={`Ten people, ${total / 60} hours of reading between them`}
      note="An invented example, before the survey’s weights."
    >
      <ul className="ten-people">
        {PANELS.map(({ measure, everyone, sum, answer }) => (
          <li key={measure}>
            <div className="ten-people__name">
              <h3>{measureName(measure)}</h3>
              <p>{sum}</p>
            </div>
            <p className="ten-people__row" aria-hidden="true">
              {READING.map((minutes, index) => (
                <Person
                  key={index}
                  state={minutes > 0 ? 'did' : everyone ? 'did-not' : 'left-out'}
                />
              ))}
            </p>
            <p className="ten-people__answer">{answer}</p>
          </li>
        ))}
      </ul>
    </AboutFigure>
  )
}
