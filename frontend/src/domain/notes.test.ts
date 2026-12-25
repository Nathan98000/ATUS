import { describe, expect, it } from 'vitest'

import {
  compareSampleNote,
  fewDiariesNote,
  fewDiariesTrendNote,
  presentNote,
  presentUnavailableReason,
  sampleNote,
  shownWarnings,
  withoutIntervalNotes,
} from './notes'

const HARMONIZED =
  'Activity codes use the BLS-harmonized 2003-25 multi-year lexicon (cross-year comparable by construction).'

describe('presentNote', () => {
  it('turns every note the API sends into plain language, keeping its numbers', () => {
    const notes = [
      'Pandemic weights (TU20FWGT): estimates represent only the comparable collection windows Jan 1 - Mar 17 and May 10 - Dec 31; annual estimates for 2020 are not possible.',
      'Pooled estimate: represents the average day across 4 survey years (1,461 days combined).',
      'Confidence interval truncated to [0, 1]; the normal approximation is poor for rates this close to a bound.',
      'Roster age is topcoded (80 in 2003-04, 85 from 2005), so age bounds of 80+ select topcoded groups, not exact ages.',
    ]
    const presented = notes.map(presentNote)
    for (const [index, note] of presented.entries()) {
      expect(note).not.toBe(notes[index])
      expect(note).not.toMatch(/TU20FWGT|replicate|lexicon|CPS|topcoded/)
    }
    expect(presented[1]).toBe(
      'This is an average day across 4 survey years combined, not a single year.',
    )
  })

  it('leaves out the notes true of every result of their kind', () => {
    // The harmonized codes (review round 5), how a difference's interval
    // allows for one survey (review round 7), where education comes from and
    // what a weekday's figure is (the owner's choice).
    const difference =
      "The difference's standard error uses per-replicate differences, which accounts for covariance between the group estimates."
    const pooled = 'Pooled estimate: represents the average day across 3 survey years.'
    const education =
      'Education comes from the CPS interview 2-5 months before the diary day and excludes respondents with missing CPS education.'
    const days =
      'Day-type estimates represent the average such day (weights are day-of-week calibrated), not a share of the overall week.'
    expect(shownWarnings([HARMONIZED, difference, education, pooled, days])).toEqual([pooled])
  })

  it('shows an unknown note verbatim', () => {
    expect(presentNote('Something new (ABCD).')).toBe('Something new (ABCD).')
  })
})

describe('presentUnavailableReason', () => {
  it('explains the 2020 gap without variable names', () => {
    const text = presentUnavailableReason(
      "TUFNWGTP is undefined for 2020 (pandemic collection suspension); estimate 2020 separately with weights='pandemic'.",
    )
    expect(text).toMatch(/^Data collection paused in spring 2020 because of COVID-19/)
    expect(text).not.toMatch(/TUFNWGTP|weights=/)
  })

  it('explains an empty group, and keeps unknown reasons', () => {
    expect(presentUnavailableReason('no respondents match the population filters')).toBe(
      'No survey respondents match the selected group in this year.',
    )
    expect(presentUnavailableReason('Some other reason.')).toBe('Some other reason.')
    expect(presentUnavailableReason(null)).toBe('No estimate is available for this year.')
  })
})

const PER_DAY = 'average_minutes_per_day'
const PER_PARTICIPANT = 'average_minutes_per_participant'
const surveyed = (n_respondents: number, n_participants: number | null = null) => ({
  n_respondents,
  n_participants,
})

describe('a figure resting on few diaries (review round 6, D7)', () => {
  it('says so below 100 diaries, and nothing at 100 or more', () => {
    expect(fewDiariesNote(surveyed(100, 40), PER_DAY)).toBeNull()
    expect(fewDiariesNote(surveyed(43, 5), PER_DAY)).toBe(
      "Only 43 people's responses are behind this figure, too few to rely on.",
    )
    expect(fewDiariesNote(surveyed(1, 1), PER_DAY)).toBe(
      "Only 1 person's responses are behind this figure, too few to rely on.",
    )
  })

  it('says when none of them did it, and of a bar why its interval is 0 to 0', () => {
    expect(fewDiariesNote(surveyed(13, 0), PER_DAY)).toBe(
      "Only 13 people's responses are behind this figure, too few to rely on. None of them did this on their diary day.",
    )
    expect(fewDiariesNote(surveyed(13, 0), PER_DAY, 'Men')).toMatch(
      / None of them did this on their diary day, which is why the interval is 0 to 0\.$/,
    )
    // However many were asked: a zero would otherwise read as certainty.
    expect(fewDiariesNote(surveyed(2597, 0), PER_DAY)).toBe(
      'None of the 2,597 people surveyed did this on their diary day.',
    )
    expect(fewDiariesNote(surveyed(2597, 0), PER_DAY, 'Men')).toBe(
      'None of the 2,597 people surveyed for the bar “Men” did this on their diary day, which is why the confidence interval is 0 to 0.',
    )
  })

  it('leaves a single figure’s notes without its interval (the owner’s choice)', () => {
    const cut =
      'Confidence interval truncated to [0, 1]; the normal approximation is poor for rates this close to a bound.'
    expect(withoutIntervalNotes([cut, 'Another note.'])).toEqual(['Another note.'])
    expect(shownWarnings([cut])).toEqual([cut])
  })

  it('names a comparison’s bar', () => {
    expect(fewDiariesNote(surveyed(43, 5), PER_DAY, 'Unemployed women')).toMatch(
      /^Only 43 people's diaries are behind the bar “Unemployed women”, too few to rely on\. With so few, the 95% confidence interval can understate the uncertainty\.$/,
    )
  })

  it('says it of a trend’s points, mentioning the band only when one is drawn', () => {
    const points = [surveyed(120), surveyed(340), null]
    expect(fewDiariesTrendNote(points, PER_DAY, true)).toBeNull()
    expect(fewDiariesTrendNote([...points, surveyed(64)], PER_DAY, true)).toBe(
      "Some points rest on fewer than 100 people's diaries, too few to rely on. With so few, the shaded band can understate the uncertainty there.",
    )
    expect(fewDiariesTrendNote([surveyed(64)], PER_DAY, false)).toBe(
      "Some points rest on fewer than 100 people's diaries, too few to rely on.",
    )
  })

  it('words the 2020 weighting without "weights" (review round 6)', () => {
    const note = presentNote(
      'Pandemic weights (TU20FWGT): represent the collection-comparable windows of 2019-2020.',
    )
    expect(note).toMatch(/^2020 is a partial year\. These figures cover only the weeks/)
    expect(note).not.toMatch(/weights/)
  })
})

describe('time among those who do it rests on the people who did it (review round 7)', () => {
  // Dancing in 2025: 11 of 6,146 people. The page said "6,146 people's
  // diaries" and gave no caution.
  const dancing = surveyed(6146, 11)

  it('cautions by the people who did it, for that measure only', () => {
    expect(fewDiariesNote(dancing, PER_PARTICIPANT)).toBe(
      'Only 11 of the people surveyed did this on their diary day, too few to rely on.',
    )
    expect(fewDiariesNote(surveyed(6146, 100), PER_PARTICIPANT)).toBeNull()
    for (const measure of [PER_DAY, 'participation_rate', 'participants_per_day']) {
      expect(fewDiariesNote(dancing, measure)).toBeNull()
    }
    expect(fewDiariesNote(surveyed(2922, 5), PER_PARTICIPANT, 'Men')).toMatch(
      /^Only 5 of the people surveyed for the bar “Men” did this on their diary day/,
    )
  })

  it('cautions a trend by them too', () => {
    const points = [surveyed(8548, 180), surveyed(6146, 11)]
    expect(fewDiariesTrendNote(points, PER_DAY, true)).toBeNull()
    expect(fewDiariesTrendNote(points, PER_PARTICIPANT, false)).toBe(
      'Some points rest on fewer than 100 people who did this on their diary day, too few to rely on.',
    )
  })

  it('names them in the small print', () => {
    expect(sampleNote(dancing, PER_PARTICIPANT)).toBe(
      'Based on the 11 people, of 6,146 surveyed, who did this on their diary day.',
    )
    expect(sampleNote(dancing, PER_DAY)).toBe("Based on 6,146 people's responses.")
    expect(sampleNote(surveyed(1, 1), PER_DAY)).toBe("Based on 1 person's responses.")
    const groups = [
      { label: 'Men', counts: surveyed(2922, 5) },
      { label: 'Women', counts: surveyed(3224, 6) },
    ]
    expect(compareSampleNote(groups, PER_PARTICIPANT)).toBe(
      'People behind each bar, who did this on their diary day: Men 5 of 2,922 surveyed · Women 6 of 3,224 surveyed.',
    )
    expect(compareSampleNote(groups, PER_DAY)).toBe(
      'Diaries behind each bar: Men 2,922 · Women 3,224.',
    )
  })
})
