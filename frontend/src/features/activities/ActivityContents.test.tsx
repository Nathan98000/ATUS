import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '../../test/render'
import { ActivityContents } from './ActivityContents'

const household = { include: ['02'], label: 'Household Activities' }

async function openPanel() {
  const user = userEvent.setup()
  const button = await screen.findByRole('button', { name: 'What’s included' })
  await user.click(button)
  return { user, button, panel: screen.getByRole('dialog') }
}

describe('ActivityContents', () => {
  it('opens a panel with every activity, in its groups', async () => {
    renderWithProviders(<ActivityContents activity={household} name="Household activities" />)
    const { panel } = await openPanel()
    expect(panel).toHaveAccessibleName('What’s in household activities')
    expect(panel).toHaveTextContent('32 activities in 10 groups. Any of them counts.')
    // Its name is read first, not its close button.
    expect(
      within(panel).getByRole('heading', { name: 'What’s in household activities' }),
    ).toHaveFocus()
    expect(within(panel).getAllByRole('heading', { level: 3 })).toHaveLength(10)
    expect(within(panel).getByText('Laundry')).toBeInTheDocument()
    expect(
      within(panel).getByRole('heading', { name: 'Other household activities' }),
    ).toBeInTheDocument()
  })

  it('does not name the group of a category that is only one', async () => {
    renderWithProviders(<ActivityContents activity={{ preset: 'sleep' }} name="Sleeping" />)
    const { panel } = await openPanel()
    expect(panel).toHaveTextContent('3 activities. Any of them counts.')
    expect(within(panel).queryByRole('heading', { level: 3 })).not.toBeInTheDocument()
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Sleeping', 'Sleeplessness', 'Other'])
  })

  it('closes by its button and by a click on the page behind, not by one inside', async () => {
    renderWithProviders(<ActivityContents activity={household} name="Household activities" />)
    const { user, button, panel } = await openPanel()
    await user.click(within(panel).getByText('Laundry'))
    expect(panel).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(button)
    fireEvent.click(screen.getByRole('dialog'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
