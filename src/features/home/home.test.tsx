import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import HomePage from './HomePage';
import * as api from './api';
import { useAuth } from '../../lib/auth';
import { useUnread } from '../messages/UnreadProvider';
import type { Profile } from '../../types/db';

vi.mock('./api', () => ({
  fetchUpcomingEvents: vi.fn(),
  fetchCurrentPracticeList: vi.fn(),
  fetchOpenPolls: vi.fn(),
  fetchPendingMemberCount: vi.fn(),
  setMyResponse: vi.fn(),
}));

vi.mock('../../lib/auth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../messages/UnreadProvider', () => ({
  useUnread: vi.fn(),
}));

const baseProfile: Profile = {
  id: 'user-123',
  full_name: 'John Doe',
  email: 'test@example.com',
  phone: null,
  voice_part: 'T1',
  role: 'member',
  status: 'active',
  locale: 'nb',
  approval_requested_at: null,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
};

function authWith(profile: Profile) {
  return {
    user: { id: profile.id, email: profile.email },
    profile,
    session: null,
    loading: false,
    isActive: profile.status === 'active',
    isEditor: profile.role === 'editor' || profile.role === 'admin',
    isAdmin: profile.role === 'admin',
    signInWithProvider: vi.fn(),
    signInWithEmail: vi.fn(),
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
  } as unknown as ReturnType<typeof useAuth>;
}

function renderHome() {
  return render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>
  );
}

const sampleEvent = {
  id: 'event-1',
  title: 'Rehearsal',
  kind: 'rehearsal',
  starts_at: '2024-06-15T17:00:00Z',
  location: 'Church',
  myResponse: null,
};

describe('HomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(authWith(baseProfile));
    vi.mocked(useUnread).mockReturnValue({ counts: {}, total: 0, refresh: () => {} });
    vi.mocked(api.fetchUpcomingEvents).mockResolvedValue([]);
    vi.mocked(api.fetchCurrentPracticeList).mockResolvedValue(null);
    vi.mocked(api.fetchOpenPolls).mockResolvedValue([]);
    vi.mocked(api.fetchPendingMemberCount).mockResolvedValue(0);
    vi.mocked(api.setMyResponse).mockResolvedValue(undefined);
  });

  it('renders sections with mocked data and the first name', async () => {
    vi.mocked(api.fetchUpcomingEvents).mockResolvedValue([sampleEvent]);
    vi.mocked(api.fetchCurrentPracticeList).mockResolvedValue({
      id: 'pl1',
      name: 'Høst 2027',
      songs: [{ id: 'song-1', title: 'Amazing Grace' }],
    });
    vi.mocked(api.fetchOpenPolls).mockResolvedValue([{ id: 'poll-1', question: 'Choose repertoire' }]);

    renderHome();

    expect(await screen.findByText('Hei, John!')).toBeInTheDocument();
    expect(await screen.findByText('Rehearsal')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Amazing Grace' })).toHaveAttribute('href', '/songs/song-1');
    expect(screen.getByText('Choose repertoire')).toBeInTheDocument();
    expect(screen.getByText('Neste øvelser og konserter')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Høst 2027' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Åpne' })).toHaveAttribute('href', '/practice-lists/pl1');
    expect(screen.getByText('Avstemninger du ikke har svart på')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se alle' })).toHaveAttribute('href', '/polls');
  });

  it('calls setMyResponse with the event id and yes, then shows the saved text', async () => {
    vi.mocked(api.fetchUpcomingEvents).mockResolvedValue([sampleEvent]);

    renderHome();

    const kommer = await screen.findByRole('button', { name: 'Kommer' });
    await userEvent.click(kommer);

    await waitFor(() => {
      expect(api.setMyResponse).toHaveBeenCalledWith('event-1', 'yes');
    });
    expect(await screen.findByText('Svar lagret')).toBeInTheDocument();
  });

  it('shows the pending notice for an admin with count > 0', async () => {
    vi.mocked(useAuth).mockReturnValue(authWith({ ...baseProfile, role: 'admin' }));
    vi.mocked(api.fetchPendingMemberCount).mockResolvedValue(3);

    renderHome();

    expect(await screen.findByText('Venter på godkjenning')).toBeInTheDocument();
    expect(screen.getByText('3 medlemmer venter på godkjenning.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Se medlemmer' })).toBeInTheDocument();
  });

  it('does not load or show the pending notice for a member', async () => {
    renderHome();

    expect(await screen.findByText('Ingen kommende arrangementer')).toBeInTheDocument();
    expect(screen.queryByText('Venter på godkjenning')).not.toBeInTheDocument();
    expect(api.fetchPendingMemberCount).not.toHaveBeenCalled();
  });

  it('shows section errors while other sections still render', async () => {
    vi.mocked(api.fetchUpcomingEvents).mockRejectedValue(new Error('Network error'));
    vi.mocked(api.fetchCurrentPracticeList).mockRejectedValue(new Error('Network error'));
    vi.mocked(api.fetchOpenPolls).mockResolvedValue([{ id: 'poll-1', question: 'Choose repertoire' }]);

    renderHome();

    expect(await screen.findByText('Kunne ikke laste arrangementer')).toBeInTheDocument();
    expect(await screen.findByText('Kunne ikke laste øvelisten')).toBeInTheDocument();
    expect(await screen.findByText('Choose repertoire')).toBeInTheDocument();
    expect(screen.getByText('Hei, John!')).toBeInTheDocument();
  });

  it('does not list unread messages: the badge on Meldinger already shows them', async () => {
    vi.mocked(useUnread).mockReturnValue({ counts: { 'group-1': 2 }, total: 2, refresh: () => {} });

    renderHome();

    expect(await screen.findByText('Neste øvelser og konserter')).toBeInTheDocument();
    expect(screen.queryByText('Uleste meldinger')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /uleste/ })).not.toBeInTheDocument();
  });

  it('shows empty texts when lists are empty', async () => {
    renderHome();

    expect(await screen.findByText('Ingen kommende arrangementer')).toBeInTheDocument();
    expect(await screen.findByText('Ingen øveliste er valgt ennå')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Øveliste' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Åpne' })).not.toBeInTheDocument();
    expect(await screen.findByText('Ingen åpne avstemninger for deg')).toBeInTheDocument();
  });

  it('shows the empty text when the current practice list has no songs', async () => {
    vi.mocked(api.fetchCurrentPracticeList).mockResolvedValue({ id: 'pl1', name: 'Høst 2027', songs: [] });

    renderHome();

    expect(await screen.findByText('Ingen sanger på øvelisten ennå')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Høst 2027' })).toBeInTheDocument();
  });

  it('links an upcoming event title to its details page', async () => {
    vi.mocked(api.fetchUpcomingEvents).mockResolvedValue([sampleEvent]);

    renderHome();

    const link = await screen.findByRole('link', { name: /Rehearsal/ });
    expect(link).toHaveAttribute('href', '/calendar/event-1');
    expect(link).not.toContainElement(screen.getByRole('button', { name: 'Kommer' }));
  });
});
