/**
 * "Average time per day" counts everyone, including people who did none of
 * the activity that day, so for anything most people skip it is far below
 * what the people who do it spend (13 minutes of commuting against 46;
 * review round 7). Such a result links to the same analysis among only the
 * people who did it. The link is written under the site's settings
 * (`withAnalysisSettings`), as the builder would write it.
 */
import type { AnalysisRequest, EstimateResponse } from '../../api/types'
import { analysisPath } from '../../domain/urlSpec'
import { withAnalysisSettings } from '../builder/state'

/**
 * The link's path when fewer than half the people surveyed did the
 * activity on their diary day, else null. Null too when none did: that
 * average would have nobody in it.
 */
export function participantsLink(
  spec: AnalysisRequest,
  result: EstimateResponse,
): string | null {
  if (result.measure !== 'average_minutes_per_day') return null
  if (result.n_participants === 0 || result.n_participants * 2 >= result.n_respondents) {
    return null
  }
  return analysisPath(
    'estimate',
    withAnalysisSettings('estimate', { ...spec, measure: 'average_minutes_per_participant' }),
  )
}
