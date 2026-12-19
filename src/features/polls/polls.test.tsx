import type { ReactElement } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { useAuth } from '../../lib/auth'
import type { PollWithDetails } from './api'
import { listPolls, getPoll, vote, listMyGroups, createPoll } from './api'
import PollsPage from './PollsPage'
import PollPage from './PollPage'
import PollEditPage from './PollEditPage'

const { mockUseAuth } = vi.hoisted(() => ({ mockUseAuth: vi.fn() }))

vi.mock('../../lib/auth', () => ({ useAuth: mockUseAuth }))

vi.mock('./api', () => ({
  listPolls: vi.fn(),
  getPoll: vi.fn(),
  vote: vi.fn(),
  listMyGroups: vi.fn(),
  createPoll: vi.fn(),
}))

type AuthValue = ReturnType<typeof useAuth>

function setAuth(isEditor: boolean) {
  mockUseAuth.mockReturnValue({
    session: null,
    user: null,
    profile: null,
    loading: false,
    isActive: true,
    isEditor,
    isAdmin: false,
    signInWithProvider: vi.fn(),
    signInWithEmail: vi.fn(),
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
  } as unknown as AuthValue)
}

function renderRoute(path: string, pattern: string, element: ReactElement) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={pattern} element={element} />
      </Routes>
    </MemoryRouter>
  )
}

const options = [
  { id: 'opt-1', label: 'Option 1', position: 0 },
  { id: 'opt-2', label: 'Option 2', position: 1 },
]

const openPoll: PollWithDetails = {
  id: 'poll-1',
  groupId: 'group-1',
  question: 'Test question',
  multiple: false,
  closesAt: null,
  isOpen: true,
  options,
  myOptionIds: [],
  results: [
    { optionId: 'opt-1', votes: 5, percent: 50 },
    { optionId: 'opt-2', votes: 5, percent: 50 },
  ],
  totalVotes: 10,
  groupName: 'Test Group',
  hasVoted: false,
}

const closedPoll: PollWithDetails = {
  ...openPoll,
  id: 'poll-2',
  isOpen: false,
  closesAt: '2020-01-01T00:00:00Z',
  results: [
    { optionId: 'opt-1', votes: 3, percent: 75 },
    { optionId: 'opt-2', votes: 1, percent: 25 },
  ],
  totalVotes: 4,
}

const groups = [{ id: 'group-1', nameNb: 'Test Group', nameEn: 'Test Group' }]

describe('polls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listPolls).mockResolvedValue([openPoll])
    vi.mocked(getPoll).mockResolvedValue(openPoll)
    vi.mocked(vote).mockResolvedValue(undefined)
    vi.mocked(listMyGroups).mockResolvedValue(groups)
    vi.mocked(createPoll).mockResolvedValue('new-poll-id')
  })

  describe('voting', () => {
    it('single choice vote payload', async () => {
      setAuth(false)
      const user = userEvent.setup()
      renderRoute('/polls/poll-1', '/polls/:id', <PollPage />)

      await user.click(await screen.findByLabelText('Option 2'))
      await user.click(screen.getByRole('button', { name: 'Stem' }))

      expect(vote).toHaveBeenCalledWith('poll-1', ['opt-2'])
      expect(screen.getByText('Medlemmene i gruppen kan se hva du stemmer.')).toBeInTheDocument()
    })

    it('multiple choice vote payload', async () => {
      setAuth(false)
      vi.mocked(getPoll).mockResolvedValue({ ...openPoll, multiple: true })
      const user = userEvent.setup()
      renderRoute('/polls/poll-1', '/polls/:id', <PollPage />)

      await user.click(await screen.findByLabelText('Option 1'))
      await user.click(screen.getByLabelText('Option 2'))
      await user.click(screen.getByRole('button', { name: 'Stem' }))

      expect(vote).toHaveBeenCalledWith('poll-1', ['opt-1', 'opt-2'])
    })

    it('change vote shows Endre stemme with my choice pre-checked', async () => {
      setAuth(false)
      vi.mocked(getPoll).mockResolvedValue({ ...openPoll, myOptionIds: ['opt-1'] })
      renderRoute('/polls/poll-1', '/polls/:id', <PollPage />)

      expect(await screen.findByRole('button', { name: 'Endre stemme' })).toBeInTheDocument()
      expect(screen.getByLabelText('Option 1')).toBeChecked()
      expect(screen.queryByRole('button', { name: 'Stem' })).not.toBeInTheDocument()
    })
  })

  describe('results', () => {
    it('shows percentages and vote counts for a closed poll', async () => {
      setAuth(false)
      vi.mocked(getPoll).mockResolvedValue(closedPoll)
      renderRoute('/polls/poll-2', '/polls/:id', <PollPage />)

      expect(await screen.findByText('Resultat')).toBeInTheDocument()
      expect(screen.getByText(/75 %/)).toBeInTheDocument()
      expect(screen.getByText(/25 %/)).toBeInTheDocument()
      expect(screen.getByText(/3 stemmer/)).toBeInTheDocument()
      expect(screen.getByText(/1 stemme\b/)).toBeInTheDocument()
    })

    it('hides percentages while open and not voted', async () => {
      setAuth(false)
      renderRoute('/polls/poll-1', '/polls/:id', <PollPage />)

      expect(await screen.findByLabelText('Option 1')).toBeInTheDocument()
      expect(screen.queryByText('Resultat')).not.toBeInTheDocument()
      expect(screen.queryByText(/%/)).not.toBeInTheDocument()
    })
  })

  describe('closed poll', () => {
    it('is read-only', async () => {
      setAuth(false)
      vi.mocked(getPoll).mockResolvedValue(closedPoll)
      renderRoute('/polls/poll-2', '/polls/:id', <PollPage />)

      expect(await screen.findByText('Avstemningen er avsluttet.')).toBeInTheDocument()
      expect(screen.queryByRole('radio')).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Stem' })).not.toBeInTheDocument()
    })
  })

  describe('PollEditPage', () => {
    it('adds options up to 10, removes down to 2', async () => {
      setAuth(true)
      const user = userEvent.setup()
      renderRoute('/polls/new', '/polls/new', <PollEditPage />)

      const inputs = () => screen.getAllByLabelText(/^Alternativ \d+$/)
      const removeButtons = () => screen.queryAllByRole('button', { name: /Fjern alternativ/ })
      expect(inputs()).toHaveLength(2)

      const addButton = screen.getByRole('button', { name: 'Legg til alternativ' })
      for (let i = 0; i < 8; i++) {
        await user.click(addButton)
      }
      expect(inputs()).toHaveLength(10)
      expect(addButton).toBeDisabled()

      await user.click(removeButtons()[0])
      expect(inputs()).toHaveLength(9)

      for (let i = 0; i < 7; i++) {
        await user.click(removeButtons()[0])
      }
      expect(inputs()).toHaveLength(2)
      expect(removeButtons()).toHaveLength(0)
    })

    it('preselects the group given in the link, but only a group the editor can post in', async () => {
      setAuth(true)
      const { unmount } = renderRoute('/polls/new?group=group-1', '/polls/new', <PollEditPage />)
      await screen.findByRole('option', { name: 'Test Group' })
      expect(screen.getByLabelText('Gruppe')).toHaveValue('group-1')
      unmount()

      renderRoute('/polls/new?group=other-group', '/polls/new', <PollEditPage />)
      await screen.findByRole('option', { name: 'Test Group' })
      await waitFor(() => expect(screen.getByLabelText('Gruppe')).toHaveValue(''))
    })

    it('closes at a typed day and 24-hour time, read as Oslo time', async () => {
      setAuth(true)
      const user = userEvent.setup()
      renderRoute('/polls/new?group=group-1', '/polls/new', <PollEditPage />)
      await screen.findByRole('option', { name: 'Test Group' })

      await user.type(screen.getByLabelText('Spørsmål'), 'Hvilken dag?')
      await user.type(screen.getByLabelText('Alternativ 1'), 'Lørdag')
      await user.type(screen.getByLabelText('Alternativ 2'), 'Søndag')
      await user.type(screen.getByLabelText('Stenger dato (valgfritt)'), '24.12.26')
      await user.type(screen.getByLabelText('Klokkeslett'), '1930')
      await user.click(screen.getByRole('button', { name: 'Opprett avstemning' }))

      await waitFor(() =>
        expect(createPoll).toHaveBeenCalledWith(expect.objectContaining({ closesAt: '2026-12-24T18:30:00.000Z' }))
      )
    })

    it('asks for a closing day when only a time is given', async () => {
      setAuth(true)
      const user = userEvent.setup()
      renderRoute('/polls/new?group=group-1', '/polls/new', <PollEditPage />)
      await screen.findByRole('option', { name: 'Test Group' })

      await user.type(screen.getByLabelText('Spørsmål'), 'Hvilken dag?')
      await user.type(screen.getByLabelText('Alternativ 1'), 'Lørdag')
      await user.type(screen.getByLabelText('Alternativ 2'), 'Søndag')
      await user.type(screen.getByLabelText('Klokkeslett'), '19:30')
      await user.click(screen.getByRole('button', { name: 'Opprett avstemning' }))

      expect(await screen.findByText(/Velg en dato for når avstemningen stenger/)).toBeInTheDocument()
      expect(createPoll).not.toHaveBeenCalled()
    })

    it('shows validation error and does not create when question is empty', async () => {
      setAuth(true)
      const user = userEvent.setup()
      renderRoute('/polls/new', '/polls/new', <PollEditPage />)

      await screen.findByRole('option', { name: 'Test Group' })
      await user.selectOptions(screen.getByLabelText('Gruppe'), 'group-1')
      const submit = screen.getByRole('button', { name: 'Opprett avstemning' })
      await waitFor(() => expect(submit).toBeEnabled())
      await user.click(submit)

      expect(await screen.findByText('Skriv inn et spørsmål.')).toBeInTheDocument()
      expect(createPoll).not.toHaveBeenCalled()
    })
  })

  describe('PollsPage', () => {
    it('member does not see the new poll link', async () => {
      setAuth(false)
      renderRoute('/polls', '/polls', <PollsPage />)

      expect(await screen.findByText('Test question')).toBeInTheDocument()
      expect(screen.queryByText('+ Ny avstemning')).not.toBeInTheDocument()
    })

    it('editor can create the first poll when there are none yet', async () => {
      setAuth(true)
      vi.mocked(listPolls).mockResolvedValue([])
      renderRoute('/polls', '/polls', <PollsPage />)

      expect(await screen.findByRole('link', { name: '+ Ny avstemning' })).toHaveAttribute('href', '/polls/new')
    })
  })
})
