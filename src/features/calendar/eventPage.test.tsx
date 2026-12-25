import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import { describe, it, expect, vi } from 'vitest';
import EventPage from './EventPage';
import { getEvent, type EventDetail } from './api';

vi.mock('./api', () => ({
  getEvent: vi.fn(),
}));

const auth = vi.hoisted(() => ({ isEditor: false }));
vi.mock('../../lib/auth', () => ({
  useAuth: () => auth,
}));

describe('EventPage', () => {
  const renderWithPracticeList = (
    practiceList: { id: string; name: string } | null,
    kind: EventDetail['kind'] = 'rehearsal',
  ) => {
    const event: EventDetail = {
      id: 'e1',
      title: 'Øvelse',
      kind,
      starts_at: '2027-09-07T18:00:00+02:00',
      ends_at: null,
      location: null,
      description: null,
      attendance_enabled: false,
      setlist_id: null,
      practice_list_id: practiceList?.id ?? null,
      created_at: '2027-01-01T00:00:00Z',
      calendar_updated_at: '2027-01-01T00:00:00Z',
      calendar_sequence: 0,
      setlist: null,
      practiceList,
    };

    vi.mocked(getEvent).mockResolvedValue(event);

    return render(
      <MemoryRouter initialEntries={['/calendar/e1']}>
        <Routes>
          <Route path="/calendar/:id" element={<EventPage />} />
        </Routes>
      </MemoryRouter>
    );
  };

  it('shows practice list link when event has a practice list', async () => {
    renderWithPracticeList({ id: 'pl1', name: 'Høst 2027' });

    const link = await screen.findByRole('link', { name: /Høst 2027/ });
    expect(link).toHaveAttribute('href', '/practice-lists/pl1');
    expect(link).toHaveTextContent('Øveliste');
  });

  it('does not show practice list line when event has no practice list', async () => {
    renderWithPracticeList(null);

    await screen.findByRole('heading', { name: 'Øvelse' });
    expect(screen.queryByText('Øveliste')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Høst 2027/ })).not.toBeInTheDocument();
  });

  it('offers editors a new setlist for a concert, but not for a rehearsal', async () => {
    auth.isEditor = true;
    try {
      const { unmount } = renderWithPracticeList(null, 'rehearsal');
      await screen.findByRole('heading', { name: 'Øvelse' });
      expect(screen.queryByRole('link', { name: /Lag settliste/ })).not.toBeInTheDocument();
      unmount();

      renderWithPracticeList(null, 'concert');
      expect(await screen.findByRole('link', { name: /Lag settliste/ })).toHaveAttribute(
        'href',
        '/setlists/new?event=e1',
      );
    } finally {
      auth.isEditor = false;
    }
  });
});
