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

describe('ActivityPicker', () => {
  it('is one more menu: named by its label and the activity, described by what it covers', async () => {
    renderWithProviders(
      <ActivityPicker value={{ preset: 'watching_tv' }} onChange={() => {}} />,
    )
    const toggle = await screen.findByRole('button', { name: 'Activity Watching TV' })
    // A few everyday words, not the survey's list (review round 7).
    expect(toggle).toHaveAccessibleDescription('TV and movies, but not at the cinema')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('reads a chart’s own link, which names a preset’s codes, as that preset', async () => {
    renderWithProviders(
      <ActivityPicker value={{ include: ['0101'], label: 'Sleeping' }} onChange={() => {}} />,
    )
    const toggle = await screen.findByRole('button', { name: 'Activity Sleeping' })
    await waitFor(() =>
      expect(toggle).toHaveAccessibleDescription('Nights, naps and lying awake'),
    )
  })

  it('says what an activity without such words includes', async () => {
    renderWithProviders(
      <ActivityPicker value={{ include: ['0201'], label: 'Housework' }} onChange={() => {}} />,
    )
    // The "n.e.c." catch-all is not offered.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Activity / })).toHaveAccessibleDescription(
        /^(Includes |Cleaning)/,
      ),
    )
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
    expect(
      screen.getByText('Covers everything the survey counts as personal care, except sleeping'),
    ).toBeInTheDocument()
    unmount()
    renderWithProviders(<ActivityPicker value={value('Working')} onChange={() => {}} />)
    expect(await screen.findByText('Any job, and looking for one')).toBeInTheDocument()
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
    await user.click(screen.getByRole('button', { name: 'Eating and drinking' }))
    expect(onChange).toHaveBeenCalledWith({ preset: 'eating_and_drinking_bls_table' })
    await user.click(screen.getByRole('button', { name: /^Activity / }))
    await user.click(screen.getByRole('button', { name: 'Leisure and sports' }))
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

  it('offers popular categories as browsing selects them, and says what each covers', async () => {
    const onChange = vi.fn()
    renderWithProviders(<ActivityPicker value={{ preset: 'sleep' }} onChange={onChange} />)
    const user = await openPicker()
    const volunteering = screen.getByRole('button', { name: 'Volunteering' })
    expect(volunteering).toHaveAccessibleDescription('Unpaid work for an organization')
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

    expect(screen.getByText('A category includes everything under it.')).toBeInTheDocument()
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
