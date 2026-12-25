import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { DAY_PARTS } from '../../domain/dayParts'
import { narrowScreen, renderWithProviders } from '../../test/render'
import { ActivityPicker } from './ActivityPicker'

async function openPicker() {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Activity / }))
  await waitFor(() => expect(screen.getByLabelText('Search activities')).toBeInTheDocument())
  return user
}

/** A tile of the open list, and one of its categories: some names are both. */
const popular = (name: string) =>
  within(screen.getByRole('list', { name: 'Popular activities' })).getByRole('button', { name })
const category = (name: string) =>
  within(screen.getByRole('list', { name: 'All categories' })).getByRole('button', { name })

describe('ActivityPicker', () => {
  it('is one more menu: named by its label and the activity, with nothing under it', async () => {
    renderWithProviders(
      <ActivityPicker value={{ preset: 'watching_tv' }} onChange={() => {}} />,
    )
    const toggle = await screen.findByRole('button', { name: 'Activity Watching TV' })
    // What it covers is said in the search's results alone (the owner's choice).
    expect(toggle).not.toHaveAccessibleDescription()
    expect(screen.queryByText(/not at the cinema/)).not.toBeInTheDocument()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('reads a chart’s own link, which names a preset’s codes, as that preset', async () => {
    renderWithProviders(
      <ActivityPicker
        value={{ include: ['120303', '120304'], label: 'Watching TV' }}
        onChange={() => {}}
      />,
    )
    const toggle = await screen.findByRole('button', { name: 'Activity Watching TV' })
    // A link's own selection would say how many codes it is.
    await waitFor(() => expect(toggle).not.toHaveAccessibleDescription())
  })

  describe('its list, over the chart (review round 7)', () => {
    async function openBesideAnother() {
      const user = userEvent.setup()
      renderWithProviders(
        <>
          <ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />
          <button type="button">next control</button>
        </>,
      )
      const toggle = await screen.findByRole('button', { name: 'Activity Sleeping' })
      await user.click(toggle)
      const search = await screen.findByLabelText('Search activities')
      return { user, toggle, search }
    }
    const list = () => screen.queryByRole('group', { name: 'Choose an activity' })

    it('takes the focus, and gives it back when it is closed', async () => {
      const { user, toggle, search } = await openBesideAnother()
      expect(search).toHaveFocus()
      await user.keyboard('{Escape}')
      expect(list()).not.toBeInTheDocument()
      expect(toggle).toHaveFocus()

      await user.click(toggle)
      await user.click(screen.getByRole('button', { name: 'Close the activity list' }))
      expect(list()).not.toBeInTheDocument()
      expect(toggle).toHaveFocus()
    })

    it('Escape clears the search first', async () => {
      const { user, search } = await openBesideAnother()
      await user.type(search, 'tv{Escape}')
      expect(search).toHaveValue('')
      expect(list()).toBeInTheDocument()
      await user.keyboard('{Escape}')
      expect(list()).not.toBeInTheDocument()
    })

    it('closes when the visitor moves on, by pointer or by Tab', async () => {
      const { user, toggle } = await openBesideAnother()
      await user.click(screen.getByRole('button', { name: 'next control' }))
      expect(list()).not.toBeInTheDocument()

      await user.click(toggle)
      await screen.findByLabelText('Search activities')
      fireEvent.focusIn(screen.getByRole('button', { name: 'next control' }))
      expect(list()).not.toBeInTheDocument()
    })

    it('stays open in the page where the controls are below the chart', async () => {
      narrowScreen()
      const { user, search } = await openBesideAnother()
      // A phone's keyboard would cover the list as it opens.
      expect(search).not.toHaveFocus()
      await user.click(screen.getByRole('button', { name: 'next control' }))
      expect(list()).toBeInTheDocument()
    })

    it('Enter in the search box never sends the form it is in', async () => {
      const user = userEvent.setup()
      const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
      renderWithProviders(
        <form onSubmit={onSubmit}>
          <ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />
          <button type="submit">Update chart</button>
        </form>,
      )
      await user.click(await screen.findByRole('button', { name: 'Activity Sleeping' }))
      await user.type(await screen.findByLabelText('Search activities'), 'texas{Enter}')
      expect(onSubmit).not.toHaveBeenCalled()
      expect(list()).toBeInTheDocument()
    })
  })

  it('names a part of the home page’s whole day as its bar does (review round 7)', async () => {
    const value = (name: string) => DAY_PARTS.find((part) => part.name === name)?.activity ?? {}
    const { unmount } = renderWithProviders(
      <ActivityPicker value={value('Washing, dressing and self-care')} onChange={() => {}} />,
    )
    // Not "Personal care, including sleep", which it leaves out.
    expect(await screen.findByText('Washing, dressing and self-care')).toBeInTheDocument()
    unmount()
    renderWithProviders(<ActivityPicker value={value('Working')} onChange={() => {}} />)
    expect(await screen.findByText('Working')).toBeInTheDocument()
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
    expect(screen.getByText('1 code, 1 excluded')).toBeInTheDocument()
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
    expect(options[working]).toHaveTextContent(
      'Popular · Main job and any others, without the commute',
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
    // One of each pair of near-twins (review round 7); search finds both.
    expect(
      within(presets).getByRole('button', { name: 'Working (main and other jobs)' }),
    ).toBeInTheDocument()
    expect(within(presets).getByRole('button', { name: 'Housework' })).toBeInTheDocument()
    expect(presets).not.toHaveTextContent(/Working and work-related|Household activities/)
    await user.click(popular('Eating and drinking'))
    expect(onChange).toHaveBeenCalledWith({ preset: 'eating_and_drinking_bls_table' })
    await user.click(screen.getByRole('button', { name: /^Activity / }))
    await user.click(popular('Leisure and sports'))
    expect(onChange).toHaveBeenCalledWith({ preset: 'leisure_and_sports_bls_table' })
  })

  it('names a selected preset without its definition qualifier', async () => {
    renderWithProviders(
      <ActivityPicker value={{ preset: 'leisure_and_sports_bls_table' }} onChange={() => {}} />,
    )
    expect(
      await screen.findByRole('button', { name: 'Activity Leisure and sports' }),
    ).toBeInTheDocument()
  })

  it('offers popular categories as browsing selects them', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()
    await user.click(popular('Volunteering'))
    expect(onChange).toHaveBeenLastCalledWith({
      include: ['15'],
      label: 'Volunteer Activities',
    })

    await user.click(screen.getByRole('button', { name: /^Activity / }))
    await user.click(category('Volunteering'))
    await user.click(screen.getByRole('button', { name: /^Everything in volunteering/ }))
    expect(onChange).toHaveBeenLastCalledWith({
      include: ['15'],
      label: 'Volunteer Activities',
    })
  })

  it('shows each popular choice as a drawing and a name, and no more', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    await openPicker()
    const tiles = within(screen.getByRole('list', { name: 'Popular activities' })).getAllByRole(
      'button',
    )
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      'Eating and drinking',
      'Housework',
      'Leisure and sports',
      'Sleeping',
      'Watching TV',
      'Working (main and other jobs)',
      'Volunteering',
      'Sports, exercise, and recreation',
      'Caring for household members',
      'Shopping',
    ])
    // A drawing of its own for each, and none that is announced.
    const drawings = tiles.map((tile) => tile.querySelector('svg'))
    expect(new Set(drawings.map((drawing) => drawing?.innerHTML)).size).toBe(tiles.length)
    for (const drawing of drawings) expect(drawing).toHaveAttribute('aria-hidden', 'true')
  })

  it.each([
    ['a preset', { preset: 'watching_tv' }, 'Watching TV'],
    [
      'a preset’s codes, as a chart’s own link has them',
      { include: ['120303', '120304'], label: 'Watching TV' },
      'Watching TV',
    ],
    ['a category', { include: ['15'], label: 'Volunteer Activities' }, 'Volunteering'],
  ])('marks the activity chosen now: %s', async (_, value, name) => {
    renderWithProviders(<ActivityPicker value={value} onChange={() => {}} />)
    await openPicker()
    const list = screen.getByRole('list', { name: 'Popular activities' })
    expect(within(list).getAllByRole('button', { current: true })).toEqual([popular(name)])
  })

  it('marks none for a link’s own selection of codes (R14)', async () => {
    renderWithProviders(
      <ActivityPicker
        value={{ include: ['15'], exclude: ['1501'], label: 'Volunteering' }}
        onChange={() => {}}
      />,
    )
    await openPicker()
    expect(screen.queryByRole('button', { current: true })).not.toBeInTheDocument()
  })

  it('never offers the "n.e.c." catch-alls, the data codes or an empty category', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.type(screen.getByLabelText('Search activities'), 'n.e.c')
    expect(await screen.findByText(/No activity matches/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search activities'))
    const categories = screen.getByRole('list', { name: 'All categories' })
    expect(categories).not.toHaveTextContent(/Data Codes/)
    // 0399's only activity is a catch-all: the category itself is not offered.
    await user.click(category('Caring for household members'))
    const opened = screen.getByRole('list', { name: 'Caring for household members' })
    expect(opened).toHaveTextContent('Caring for household adults')
    expect(opened).not.toHaveTextContent(/NonHH|non-household members/i)
  })

  it('opens a category in the list’s place, and says what choosing it covers', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()

    await user.click(category('Personal care, including sleep'))
    expect(screen.queryByRole('list', { name: 'Popular activities' })).not.toBeInTheDocument()
    // The button that opened it is gone: its heading has the focus.
    expect(
      screen.getByRole('heading', { name: 'Personal care, including sleep' }),
    ).toHaveFocus()
    const opened = screen.getByRole('list', { name: 'Personal care, including sleep' })
    expect(within(opened).getAllByRole('button')[0]).toHaveTextContent(
      'Everything in personal care, including sleepSleeping, washing, dressing and looking after your health',
    )
    // A group is chosen whole, or opened for one activity of it.
    await user.click(within(opened).getByRole('button', { name: 'Sleeping' }))
    expect(onChange).toHaveBeenLastCalledWith({ include: ['0101'], label: 'Sleeping' })

    await user.click(screen.getByRole('button', { name: /^Activity / }))
    await user.click(category('Personal care, including sleep'))
    const toggle = screen.getByRole('button', { name: '2 activities in Sleeping' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Sleeplessness' })).not.toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: 'Sleeplessness' }))
    expect(onChange).toHaveBeenLastCalledWith({ include: ['010102'], label: 'Sleeplessness' })
  })

  it('goes back to where the category was opened from', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.click(category('Traveling'))
    await user.click(screen.getByRole('button', { name: 'All activities' }))
    expect(screen.getByRole('list', { name: 'Popular activities' })).toBeInTheDocument()
    await waitFor(() => expect(category('Traveling')).toHaveFocus())
  })

  it('searches everything from inside a category, and keeps the focus in the box', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.click(category('Traveling'))
    const search = screen.getByLabelText('Search activities')
    await user.type(search, 'tv')
    expect((await screen.findAllByRole('option'))[0]).toHaveTextContent('Watching TV')
    await user.clear(search)
    expect(screen.getByRole('list', { name: 'Popular activities' })).toBeInTheDocument()
    expect(search).toHaveFocus()
  })

  it('opens the group that holds the activity chosen now, and marks it', async () => {
    renderWithProviders(
      <ActivityPicker
        value={{ include: ['010102'], label: 'Sleeplessness' }}
        onChange={() => {}}
      />,
    )
    const user = await openPicker()
    await user.click(category('Personal care, including sleep'))
    expect(screen.getAllByRole('button', { current: true })).toEqual([
      screen.getByRole('button', { name: 'Sleeplessness' }),
    ])
  })

  it('opens a category’s only group, and none of a single activity', async () => {
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={() => {}} />)
    const user = await openPicker()
    await user.click(category('Phone calls'))
    expect(
      screen.getByRole('button', { name: /^\d+ activities in Telephone calls/ }),
    ).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: 'All activities' }))
    await user.click(category('Household activities'))
    expect(screen.getByRole('button', { name: 'Animals and pets' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /in Animals and pets/ })).toBeNull()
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
    const browse = screen.getByRole('button', { name: 'Browse all categories' })
    expect(screen.getByRole('listbox')).not.toContainElement(browse)
    await user.click(browse)
    expect(search).toHaveValue('')
    expect(screen.getByRole('list', { name: 'All categories' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'All categories' })).toHaveFocus(),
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
