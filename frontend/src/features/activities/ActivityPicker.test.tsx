import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { DAY_PARTS } from '../../domain/dayParts'
import { renderWithProviders } from '../../test/render'
import { ActivityPicker } from './ActivityPicker'

async function openPicker() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Change activity' }))
  await waitFor(() => expect(screen.getByLabelText('Search activities')).toBeInTheDocument())
  return user
}

describe('ActivityPicker', () => {
  it('shows the current selection with what it includes', async () => {
    renderWithProviders(
      <ActivityPicker value={{ include: ['0101'], label: 'Sleeping' }} onChange={() => {}} />,
    )
    await waitFor(() =>
      // Sleeping and sleeplessness; the "n.e.c." catch-all is not offered.
      expect(screen.getByText('Includes sleeping; sleeplessness')).toBeInTheDocument(),
    )
  })

  it('puts "Change activity" right beside the activity’s name (review round 5)', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const name = await screen.findByText('Sleeping', { selector: '.activity-picker__name' })
    const line = name.parentElement as HTMLElement
    expect(line).toHaveClass('activity-picker__line')
    expect(within(line).getByRole('button', { name: 'Change activity' })).toBe(
      name.nextElementSibling,
    )
  })

  it('says what a selected preset includes (review round 4)', async () => {
    renderWithProviders(
      <ActivityPicker value={{ preset: 'watching_tv' }} onChange={() => {}} />,
    )
    expect(
      await screen.findByText(
        'Includes television and movies (not religious); television (religious)',
      ),
    ).toBeInTheDocument()
  })

  it('names a part of the home page’s whole day as its bar does (review round 7)', async () => {
    const value = (name: string) => DAY_PARTS.find((part) => part.name === name)?.activity ?? {}
    const { unmount } = renderWithProviders(
      <ActivityPicker value={value('Washing, dressing and self-care')} onChange={() => {}} />,
    )
    // Not "Personal care, including sleep", which it leaves out.
    expect(await screen.findByText('Washing, dressing and self-care')).toBeInTheDocument()
    expect(
      screen.getByText('Covers everything the survey counts as personal care, except sleeping'),
    ).toBeInTheDocument()
    unmount()
    renderWithProviders(<ActivityPicker value={value('Working')} onChange={() => {}} />)
    expect(await screen.findByText(/^Includes working; work-related/)).toBeInTheDocument()
    expect(screen.queryByText(/codes?\b/)).toBeNull()
  })

  it('never names a link’s one code without saying what the link leaves out', async () => {
    renderWithProviders(
      <ActivityPicker
        value={{ include: ['01'], exclude: ['0101'], label: 'Grooming' }}
        onChange={() => {}}
      />,
    )
    expect(await screen.findByText('Grooming')).toBeInTheDocument()
    expect(screen.getByText('— 1 code, 1 excluded')).toBeInTheDocument()
    expect(screen.queryByText('Personal care, including sleep')).toBeNull()
  })

  it('searches the lexicon and selects with the keyboard', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()

    await user.type(screen.getByLabelText('Search activities'), 'television')
    const options = await screen.findAllByRole('option')
    // The preset first, then the lexicon's entries under plain names.
    expect(options[0]).toHaveTextContent('Watching TV')
    expect(options[1]).toHaveTextContent('Television and movies (not religious)')
    expect(options[1]).toHaveTextContent('Socializing, relaxing, and leisure')

    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith({
      include: ['120303'],
      label: 'Television and movies (not religious)',
    })
  })

  it('finds activities by everyday words, presets included (review round 4)', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()
    const search = screen.getByLabelText('Search activities')

    await user.type(search, 'tv')
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('Watching TV')
    await user.clear(search)
    await user.type(search, 'chores')
    const chores = await screen.findAllByRole('option')
    expect(chores[0]).toHaveTextContent('Housework')
    await user.click(chores[0] as HTMLElement)
    expect(onChange).toHaveBeenCalledWith({ preset: 'housework' })
  })

  it('ranks a word that starts with the search before one containing it (review round 6)', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.type(screen.getByLabelText('Search activities'), 'work')
    const options = await screen.findAllByRole('option')
    const names = options.map((option) => option.textContent ?? '')
    const working = names.findIndex((name) => name.startsWith('Working (main and other jobs)'))
    const housework = names.findIndex((name) => name.startsWith('Housework'))
    expect(working).toBeGreaterThanOrEqual(0)
    expect(working).toBeLessThan(housework)
    // A catch-all the preset lists is counted, never named (review round 6).
    expect(options[working]).toHaveTextContent(
      'Includes work, main job; work, other job(s); and 1 more',
    )
    expect(options[working]).not.toHaveTextContent('n.e.c.')
  })

  it('offers presets from the API under plain names and selects one', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()

    const presets = screen.getByRole('list', { name: 'Popular activities' })
    expect(presets).not.toHaveTextContent(/BLS table/)
    // Two presets are both "Eating and drinking": only the BLS-table one is offered.
    expect(
      within(presets).getAllByRole('button', { name: 'Eating and drinking' }),
    ).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Eating and drinking' }))
    expect(onChange).toHaveBeenCalledWith({ preset: 'eating_and_drinking_bls_table' })
    await user.click(screen.getByRole('button', { name: 'Change activity' }))
    await user.click(screen.getByRole('button', { name: 'Leisure and sports' }))
    expect(onChange).toHaveBeenCalledWith({ preset: 'leisure_and_sports_bls_table' })
  })

  it('names a selected preset without its definition qualifier', async () => {
    renderWithProviders(
      <ActivityPicker value={{ preset: 'leisure_and_sports_bls_table' }} onChange={() => {}} />,
    )
    expect(
      await screen.findByText('Leisure and sports', { selector: '.activity-picker__name' }),
    ).toBeInTheDocument()
  })

  it('offers popular categories as browsing selects them, and says what each includes', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()
    const volunteering = screen.getByRole('button', { name: 'Volunteering' })
    expect(volunteering).toHaveAccessibleDescription(/^Includes /)
    await user.click(volunteering)
    expect(onChange).toHaveBeenCalledWith({ include: ['15'], label: 'Volunteer Activities' })
  })

  it('never offers the "n.e.c." catch-alls, the data codes or an empty category', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.type(screen.getByLabelText('Search activities'), 'n.e.c')
    expect(await screen.findByText(/No activity matches/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search activities'))
    const tree = screen.getByRole('list', { name: 'Activity categories' })
    expect(tree).not.toHaveTextContent(/Data Codes/)
    // 0399's only activity is a catch-all: the category itself is not offered.
    await user.click(
      screen.getByRole('button', { name: 'Expand Caring for household members' }),
    )
    expect(tree).not.toHaveTextContent(/NonHH|non-household members/i)
  })

  it('browses the hierarchy and communicates category semantics', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()

    expect(
      screen.getByText(/Selecting a category includes every activity beneath it/),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: /Expand Personal care, including sleep/ }),
    )
    await user.click(screen.getByRole('button', { name: /Sleeping.*2 activities/ }))
    expect(onChange).toHaveBeenCalledWith({ include: ['0101'], label: 'Sleeping' })
  })

  it('shows an empty state for hopeless searches', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.type(screen.getByLabelText('Search activities'), 'quidditch')
    expect(await screen.findByText(/No activity matches/)).toBeInTheDocument()
  })

  it('says what the box finds and what the site lacks, and offers the lists (review round 7)', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    const search = screen.getByRole('combobox', { name: 'Search activities' })
    await user.type(search, 'texas')
    const empty = await screen.findByRole('option')
    expect(empty).toHaveTextContent(
      'No activity matches “texas”. This box finds activities, such as cooking, commute or gardening. Results are for the whole country; the site has none by state or city.',
    )
    // Announced as the active option; a listbox may hold only options.
    expect(search).toHaveAttribute('aria-activedescendant', empty.id)
    const browse = screen.getByRole('button', { name: 'Browse all activities' })
    expect(screen.getByRole('listbox')).not.toContainElement(browse)
    await user.click(browse)
    expect(search).toHaveValue('')
    expect(screen.getByRole('list', { name: 'Activity categories' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Browse all activities' })).toHaveFocus(),
    )
  })

  it.each([
    ['shower', /Washing, dressing and grooming oneself/],
    ['getting ready', /Washing, dressing and grooming oneself/],
    ['walking the dog', /Animals and pets.*1 activity$/],
    ['yard work', /Lawn, garden, and houseplants/],
    ['doctor', /Medical and care services/],
    ['insomnia', /Sleeplessness/],
    ['email', /e-mail and messages/],
    ['bills', /Financial management/],
    ['college', /Taking class/],
    ['baking', /Food and drink preparation$/],
  ])('finds an activity from “%s” (review round 7)', async (word, name) => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.type(screen.getByLabelText('Search activities'), word)
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent(name)
  })
})
