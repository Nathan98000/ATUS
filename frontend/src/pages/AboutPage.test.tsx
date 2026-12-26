/**
 * The About page: what it says of the survey, its links, and the numbers in
 * its figures.
 */
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DIARY } from '../features/about/DiaryFigure'
import { PANELS } from '../features/about/TenPeopleFigure'
import { SAMPLE_BY_DAY } from '../features/about/WeekFigure'
import { COLLECTED_DAYS, MISSING_DAYS } from '../features/about/Year2020Figure'
import { renderWithProviders } from '../test/render'
import { AboutPage } from './AboutPage'

/** A part of the page, which its heading names. */
const part = (name: string) => screen.getByRole('region', { name })

/** Its words, on one line. */
const words = (name: string) => (part(name).textContent ?? '').replace(/\s+/g, ' ')

describe('About page: what it says of the survey', () => {
  it('claims no more for the survey than BLS does', () => {
    renderWithProviders(<AboutPage />)
    const text = words('What the survey measures')
    // The User's Guide: the first federally administered, continuous survey on
    // time use; not the only one.
    expect(text).toContain('the first continuous federal survey of time use')
    expect(text).not.toMatch(/\bonly\b/)
    expect(text).toMatch(/not active-duty military personnel or people in institutions/)
  })

  it('gives the days of 2020 without diaries, and both uses of its weights', () => {
    renderWithProviders(<AboutPage />)
    const text = words('Why 2020 is different')
    expect(text).toContain('no diaries for March 18 to May 9')
    expect(text).toContain(
      'The site uses them for 2020, and for 2019 when the two are combined.',
    )
  })

  it('every link under its title lands on a heading that takes the focus', () => {
    renderWithProviders(<AboutPage />)
    const links = within(screen.getByRole('navigation', { name: 'On this page' })).getAllByRole(
      'link',
    )
    const targets = links.map((link) => link.getAttribute('href')?.slice(1) ?? '')
    const headings = screen.getAllByRole('heading', { level: 2 })
    expect(targets).toEqual(['survey', 'weights', 'year-2020', 'statistics', 'data'])
    expect(headings.map((heading) => heading.id)).toEqual(targets)
    for (const heading of headings) expect(heading).toHaveAttribute('tabindex', '-1')
  })
})

describe('About page: its figures', () => {
  it('the invented diary has every hour of the day exactly once', () => {
    const stretches = DIARY.flatMap((row) => row.stretches).sort(([a], [b]) => a - b)
    expect(stretches[0]?.[0]).toBe(0)
    for (const [index, [, to]] of stretches.entries()) {
      expect(stretches[index + 1]?.[0] ?? 24).toBe(to)
    }
  })

  it('the days of the week share the whole sample, half of it at the weekend', () => {
    const sum = (days: typeof SAMPLE_BY_DAY) =>
      days.reduce((total, { percent }) => total + percent, 0)
    expect(sum(SAMPLE_BY_DAY)).toBe(100)
    expect(sum(SAMPLE_BY_DAY.filter(({ day }) => day.startsWith('S')))).toBe(50)
  })

  it('2020 has 313 days with diaries and 53 without', () => {
    expect([COLLECTED_DAYS, MISSING_DAYS]).toEqual([313, 53])
    // Its calendar has a square for each, and leaves out the right ones.
    const { container } = renderWithProviders(<AboutPage />)
    const months = Array.from(container.querySelectorAll('.year__month'), (month) => ({
      name: month.querySelector('.year__name')?.textContent,
      days: month.querySelectorAll('.year__day').length,
      none: month.querySelectorAll('.year__day--none').length,
    }))
    expect(months.reduce((sum, { days }) => sum + days, 0)).toBe(COLLECTED_DAYS + MISSING_DAYS)
    expect(months[1]).toEqual({ name: 'Feb', days: 29, none: 0 })
    expect(months.filter(({ none }) => none > 0)).toEqual([
      { name: 'Mar', days: 31, none: 14 },
      { name: 'Apr', days: 30, none: 30 },
      { name: 'May', days: 31, none: 9 },
    ])
  })

  it('the ten people give each statistic its own answer', () => {
    expect(PANELS.map(({ sum, answer }) => `${sum} = ${answer}`)).toEqual([
      '5 hours ÷ all 10 people = 30m',
      '5 hours ÷ the 4 who read = 1h 15m',
      '4 of 10 people read that day = 40%',
    ])
  })

  it('invented numbers are said to be invented', () => {
    renderWithProviders(<AboutPage />)
    const note = (title: RegExp) =>
      screen.getByText(title).closest('figure')?.querySelector('.about-figure__note')
        ?.textContent
    expect(note(/One person’s diary/)).toMatch(/^An invented day/)
    expect(note(/Ten people/)).toMatch(/^An invented example/)
  })
})
