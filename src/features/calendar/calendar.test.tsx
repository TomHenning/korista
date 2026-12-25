import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import type { Event as CalendarEvent } from '../../types/db';
import { listEvents, myResponses, createEvents, getEvent, updateEvent, updateEvents, deleteEvents } from './api';
import { groupByMonth } from './grouping';
import { buildIcs } from './ics';
import { weeklyLocalStarts } from './recurrence';
import { fromOsloInput, toOsloInput } from '../../lib/format';
import CalendarPage from './CalendarPage';
import EventEditPage from './EventEditPage';
import { listSetlists } from '../setlists/api';
import { CHOIR_NAME } from '../../config';

// Real Norwegian strings are used: src/test/setup.ts loads i18n (nb) for every test.
const mockAuth = vi.hoisted(() => ({
  user: { id: 'user-1' },
  profile: { id: 'user-1', role: 'member', status: 'active' },
  isActive: true,
  isEditor: false,
  isAdmin: false,
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => mockAuth,
}));

vi.mock('../setlists/api', () => ({
  listSetlists: vi.fn(() =>
    Promise.resolve([{ id: 'sl1', name: 'Høstkonsert', archived: false, songCount: 5, events: [], practiceList: null }]),
  ),
}));

vi.mock('../practiceLists/api', () => ({
  listActivePracticeLists: vi.fn(() =>
    Promise.resolve([
      { id: 'pl0', name: 'Vår 2027', isCurrent: false },
      { id: 'pl1', name: 'Høst 2027', isCurrent: true },
    ]),
  ),
}));

vi.mock('./api', () => ({
  listEvents: vi.fn(),
  myResponses: vi.fn(),
  getEvent: vi.fn(),
  createEvents: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
  updateEvents: vi.fn(),
  deleteEvents: vi.fn(),
}));

const concert: CalendarEvent = {
  id: 'evt-1',
  title: 'Vårkonsert',
  kind: 'concert',
  starts_at: '2027-05-15T18:00:00.000Z',
  ends_at: '2027-05-15T20:00:00.000Z',
  location: 'Storkirken',
  description: null,
  attendance_enabled: true,
  setlist_id: null,
  practice_list_id: null,
  created_at: '2027-01-01T00:00:00.000Z',
  calendar_updated_at: '2027-01-01T00:00:00.000Z',
  calendar_sequence: 0,
};

describe('groupByMonth', () => {
  it('groups events by month in Oslo time', () => {
    const events = [
      { id: '1', starts_at: '2027-03-20T18:00:00.000Z' },
      { id: '2', starts_at: '2027-03-27T18:00:00.000Z' },
      { id: '3', starts_at: '2027-04-03T18:00:00.000Z' },
    ];

    const groups = groupByMonth(events, 'nb');

    expect(groups).toHaveLength(2);
    expect(groups[0].key).toBe('2027-03');
    expect(groups[0].label).toContain('2027');
    expect(groups[0].events).toHaveLength(2);
    expect(groups[1].key).toBe('2027-04');
    expect(groups[1].label).toContain('2027');
    expect(groups[1].events).toHaveLength(1);
  });
});

describe('buildIcs', () => {
  it('produces CRLF lines, escapes text and folds long lines', () => {
    const ics = buildIcs(
      {
        id: 'evt-1',
        title: 'Øvelse, del 1; stemmer',
        startsAt: '2027-01-15T18:00:00.000Z',
        endsAt: '2027-01-15T20:00:00.000Z',
        location: 'Kirken',
        description: 'Linje 1\nLinje 2',
      },
      new Date('2027-01-01T12:00:00.000Z'),
    );

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('END:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('END:VEVENT');

    // CRLF only: no bare \n after removing CRLF pairs
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');

    expect(ics).toContain('DTSTART:20270115T180000Z');
    expect(ics).toContain('SUMMARY:Øvelse\\, del 1\\; stemmer');
    expect(ics).toContain('DESCRIPTION:Linje 1\\nLinje 2');

    for (const line of ics.split('\r\n')) {
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });

  it('uses the choir name in PRODID and a neutral UID', () => {
    const ics = buildIcs(
      {
        id: 'evt-1',
        title: 'Øvelse',
        startsAt: '2027-01-15T18:00:00.000Z',
        endsAt: null,
        location: null,
        description: null,
      },
      new Date('2027-01-01T12:00:00.000Z'),
    );

    expect(ics).toContain(`PRODID:-//${CHOIR_NAME}//Kalender//NO`);
    expect(ics).toContain('UID:evt-1@choir-app');
  });

  it('accepts Supabase timestamps with an offset', () => {
    const ics = buildIcs({
      id: 'evt-2',
      title: 'Konsert',
      startsAt: '2027-06-01T17:30:00+00:00',
      endsAt: '2027-06-01T21:30:00+02:00',
      location: null,
      description: null,
    });
    expect(ics).toContain('DTSTART:20270601T173000Z');
    expect(ics).toContain('DTEND:20270601T193000Z');
  });

  it('folds by UTF-8 bytes without splitting characters', () => {
    const ics = buildIcs({
      id: 'evt-3',
      title: 'Øvelse',
      startsAt: '2027-01-15T18:00:00.000Z',
      endsAt: null,
      location: null,
      description: 'æøå '.repeat(40),
    });
    const encoder = new TextEncoder();
    const lines = ics.split('\r\n');
    for (const line of lines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain(`DESCRIPTION:${'æøå '.repeat(40)}`);
  });
});

describe('weeklyLocalStarts and fromOsloInput', () => {
  it('generates weekly occurrences across the DST change', () => {
    expect(weeklyLocalStarts('2027-03-20T19:00', '2027-04-10')).toEqual([
      '2027-03-20T19:00',
      '2027-03-27T19:00',
      '2027-04-03T19:00',
      '2027-04-10T19:00',
    ]);
  });

  it('round-trips each occurrence through fromOsloInput and toOsloInput', () => {
    for (const local of weeklyLocalStarts('2027-03-20T19:00', '2027-04-10')) {
      expect(toOsloInput(fromOsloInput(local))).toBe(local);
    }
  });

  it('uses UTC+1 before and UTC+2 after the DST change', () => {
    expect(fromOsloInput('2027-03-20T19:00')).toMatch(/18:00:00\.000Z$/);
    expect(fromOsloInput('2027-04-03T19:00')).toMatch(/17:00:00\.000Z$/);
  });
});

describe('CalendarPage', () => {
  const renderCalendar = (isEditor: boolean, events: CalendarEvent[] = [concert]) => {
    mockAuth.isEditor = isEditor;
    mockAuth.profile.role = isEditor ? 'editor' : 'member';
    vi.mocked(listEvents).mockResolvedValue(events);
    vi.mocked(myResponses).mockResolvedValue({ 'evt-1': 'yes' });

    return render(
      <MemoryRouter initialEntries={['/calendar']}>
        <Routes>
          <Route path="/calendar" element={<CalendarPage />} />
        </Routes>
      </MemoryRouter>,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.isEditor = false;
  });

  it('shows "+ Ny hendelse" and the report link for editors', async () => {
    renderCalendar(true);

    await waitFor(() => {
      expect(screen.getByText('Vårkonsert')).toBeInTheDocument();
    });

    expect(screen.getByText('+ Ny hendelse')).toBeInTheDocument();
    expect(screen.getByText('Fremmøterapport')).toBeInTheDocument();
  });

  it('does not show "+ Ny hendelse" for members', async () => {
    renderCalendar(false);

    await waitFor(() => {
      expect(screen.getByText('Vårkonsert')).toBeInTheDocument();
    });

    expect(screen.queryByText('+ Ny hendelse')).not.toBeInTheDocument();
    expect(screen.queryByText('Fremmøterapport')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Velg flere' })).toBeNull();
  });

  describe('selecting several events', () => {
    const rehearsal: CalendarEvent = { ...concert, id: 'evt-2', title: 'Øvelse uke 20', kind: 'rehearsal' };

    async function startSelecting() {
      renderCalendar(true, [concert, rehearsal]);
      await userEvent.click(await screen.findByRole('button', { name: 'Velg flere' }));
      await userEvent.click(screen.getByLabelText('Vårkonsert'));
      await userEvent.click(screen.getByLabelText('Øvelse uke 20'));
    }

    it('changes the type of the chosen events and loads the list again', async () => {
      vi.mocked(updateEvents).mockResolvedValue(undefined);
      await startSelecting();
      expect(screen.getByText('2 valgt')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Vårkonsert/ })).toBeNull();

      await userEvent.selectOptions(screen.getByLabelText('Ny type'), 'concert');
      await userEvent.click(screen.getByRole('button', { name: 'Endre type' }));

      expect(updateEvents).toHaveBeenCalledWith(['evt-1', 'evt-2'], { kind: 'concert' });
      expect(await screen.findByText('2 hendelser endret.')).toBeInTheDocument();
      expect(listEvents).toHaveBeenCalledTimes(2);
      expect(await screen.findByRole('link', { name: /Vårkonsert/ })).toHaveAttribute('href', '/calendar/evt-1');
    });

    it('turns attendance off', async () => {
      vi.mocked(updateEvents).mockResolvedValue(undefined);
      await startSelecting();
      await userEvent.click(screen.getByRole('button', { name: 'Slå av fremmøte' }));
      expect(updateEvents).toHaveBeenCalledWith(['evt-1', 'evt-2'], { attendance_enabled: false });
    });

    it('deletes only after the question is confirmed', async () => {
      vi.mocked(deleteEvents).mockResolvedValue(undefined);
      await startSelecting();

      await userEvent.click(screen.getByRole('button', { name: 'Slett' }));
      expect(screen.getByText('Slette 2 hendelser?')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Avbryt' }));
      expect(deleteEvents).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: 'Slett' }));
      const confirm = screen.getAllByRole('button', { name: 'Slett' }).at(-1) as HTMLElement;
      await userEvent.click(confirm);
      expect(deleteEvents).toHaveBeenCalledWith(['evt-1', 'evt-2']);
      expect(await screen.findByText('2 hendelser slettet.')).toBeInTheDocument();
    });

    it('keeps the selection when the change fails', async () => {
      vi.mocked(updateEvents).mockRejectedValue(new Error('nope'));
      await startSelecting();
      await userEvent.click(screen.getByRole('button', { name: 'Slå på fremmøte' }));
      expect(await screen.findByText('Kunne ikke endre hendelsene.')).toBeInTheDocument();
      expect(screen.getByLabelText('Vårkonsert')).toBeChecked();
    });

    it('goes back to links with Ferdig', async () => {
      await startSelecting();
      await userEvent.click(screen.getByRole('button', { name: 'Ferdig' }));
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.getByRole('link', { name: /Øvelse uke 20/ })).toHaveAttribute('href', '/calendar/evt-2');
    });
  });
});

describe('EventEditPage', () => {
  const renderEventEdit = (isEditor: boolean) => {
    mockAuth.isEditor = isEditor;
    mockAuth.profile.role = isEditor ? 'editor' : 'member';
    vi.mocked(createEvents).mockResolvedValue([]);

    return render(
      <MemoryRouter initialEntries={['/calendar/new']}>
        <Routes>
          <Route path="/calendar/new" element={<EventEditPage />} />
          <Route path="/calendar/:id/edit" element={<EventEditPage />} />
          <Route path="/calendar" element={<div>Kalenderside</div>} />
        </Routes>
      </MemoryRouter>,
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.isEditor = false;
  });

  it('shows the required-field message and does not save when the title is empty (editor)', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);

    await waitFor(() => {
      expect(screen.getByLabelText('Tittel')).toBeInTheDocument();
    });

    await user.click(screen.getByText('Lagre'));

    expect(createEvents).not.toHaveBeenCalled();
    expect(screen.getAllByText('Obligatorisk felt').length).toBeGreaterThan(0);
  });

  it('rejects a weekly repeat end date before the first date with its own message', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);

    await waitFor(() => {
      expect(screen.getByLabelText('Tittel')).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText('Tittel'), 'Øvelse');
    fireEvent.change(screen.getByLabelText('Dato'), { target: { value: '2027-03-20' } });
    fireEvent.change(screen.getByLabelText('Starttid'), { target: { value: '19:00' } });
    fireEvent.change(screen.getByLabelText('Gjenta ukentlig til'), {
      target: { value: '2027-03-01' },
    });

    await user.click(screen.getByText('Lagre'));

    expect(createEvents).not.toHaveBeenCalled();
    expect(
      screen.getByText('Gjentakelsen må slutte etter første dato.'),
    ).toBeInTheDocument();
  });

  it('does not show the title field for members', async () => {
    renderEventEdit(false);

    await waitFor(() => {
      expect(screen.getByText('Ingen tilgang')).toBeInTheDocument();
    });

    expect(screen.queryByLabelText('Tittel')).not.toBeInTheDocument();
  });

  async function fillRehearsal(user: ReturnType<typeof userEvent.setup>) {
    await user.type(await screen.findByLabelText('Tittel'), 'Øvelse');
    fireEvent.change(screen.getByLabelText('Dato'), { target: { value: '2027-09-01' } });
    fireEvent.change(screen.getByLabelText('Starttid'), { target: { value: '19:00' } });
  }

  it('starts a new rehearsal in the current practice list', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);
    await fillRehearsal(user);

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Øveliste' })).toHaveValue('pl1'));
    await user.click(screen.getByText('Lagre'));

    await waitFor(() => expect(createEvents).toHaveBeenCalled());
    expect(vi.mocked(createEvents).mock.calls[0][0][0]).toMatchObject({ kind: 'rehearsal', practice_list_id: 'pl1' });
  });

  it('saves no practice list when Ingen is chosen', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);
    await fillRehearsal(user);

    const select = await screen.findByRole('combobox', { name: 'Øveliste' });
    await waitFor(() => expect(select).toHaveValue('pl1'));
    await user.selectOptions(select, 'Ingen');
    await user.click(screen.getByText('Lagre'));

    await waitFor(() => expect(createEvents).toHaveBeenCalled());
    expect(vi.mocked(createEvents).mock.calls[0][0][0]).toMatchObject({ practice_list_id: null });
  });

  it('keeps an archived practice list on an event being edited', async () => {
    mockAuth.isEditor = true;
    mockAuth.profile.role = 'editor';
    vi.mocked(getEvent).mockResolvedValue({
      ...concert,
      kind: 'rehearsal',
      practice_list_id: 'old',
      practiceList: { id: 'old', name: 'Høst 2026' },
    });
    vi.mocked(updateEvent).mockResolvedValue();
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/calendar/evt-1/edit']}>
        <Routes>
          <Route path="/calendar/:id/edit" element={<EventEditPage />} />
          <Route path="/calendar/:id" element={<div>Hendelse</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const select = await screen.findByRole('combobox', { name: 'Øveliste' });
    await waitFor(() => expect(select).toHaveValue('old'));
    expect(screen.getByRole('option', { name: 'Høst 2026' })).toBeInTheDocument();
    await user.click(screen.getByText('Lagre'));

    await waitFor(() => expect(updateEvent).toHaveBeenCalledWith('evt-1', expect.objectContaining({ practice_list_id: 'old' })));
  });
  it('offers a rehearsal a practice list and no setlist', async () => {
    renderEventEdit(true);
    await screen.findByRole('combobox', { name: 'Øveliste' });
    await waitFor(() => expect(listSetlists).toHaveBeenCalled());
    expect(screen.queryByRole('combobox', { name: 'Settliste' })).not.toBeInTheDocument();
  });

  it('offers a concert a setlist and saves no practice list', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);
    await fillRehearsal(user);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Øveliste' })).toHaveValue('pl1'));

    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'Konsert');
    expect(screen.queryByRole('combobox', { name: 'Øveliste' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Settliste' }), 'Høstkonsert');
    await user.click(screen.getByText('Lagre'));

    await waitFor(() => expect(createEvents).toHaveBeenCalled());
    expect(vi.mocked(createEvents).mock.calls[0][0][0]).toMatchObject({
      kind: 'concert',
      setlist_id: 'sl1',
      practice_list_id: null,
    });
  });

  it('offers «Annet» both a setlist and a practice list', async () => {
    const user = userEvent.setup();
    renderEventEdit(true);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Type' }), 'Annet');
    expect(await screen.findByRole('combobox', { name: 'Settliste' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Øveliste' })).toBeInTheDocument();
  });

  it('keeps the setlist a rehearsal already has in view and saved', async () => {
    mockAuth.isEditor = true;
    mockAuth.profile.role = 'editor';
    vi.mocked(getEvent).mockResolvedValue({ ...concert, kind: 'rehearsal', setlist_id: 'sl1', practiceList: null });
    vi.mocked(updateEvent).mockResolvedValue();
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/calendar/evt-1/edit']}>
        <Routes>
          <Route path="/calendar/:id/edit" element={<EventEditPage />} />
          <Route path="/calendar/:id" element={<div>Hendelse</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const select = await screen.findByRole('combobox', { name: 'Settliste' });
    await waitFor(() => expect(select).toHaveValue('sl1'));
    await user.click(screen.getByText('Lagre'));

    await waitFor(() => expect(updateEvent).toHaveBeenCalledWith('evt-1', expect.objectContaining({ setlist_id: 'sl1' })));
  });
});
