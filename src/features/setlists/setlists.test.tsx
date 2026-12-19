import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { moveItem, filterSongOptions, groupByHeading, practiceListSuggestions } from './logic';
import type { ProgramItem, SetlistDetail } from './api';

const mocks = vi.hoisted(() => ({
  listSetlists: vi.fn(),
  fetchSetlist: vi.fn(),
  createSetlist: vi.fn(),
  saveSetlist: vi.fn(),
  setSetlistArchived: vi.fn(),
  deleteSetlist: vi.fn(),
  fetchSongOptions: vi.fn(),
  setSetlistPracticeList: vi.fn(),
  listActivePracticeLists: vi.fn(),
  fetchPracticeListSongIds: vi.fn(),
  editor: true,
}));

vi.mock('./api', () => ({
  listSetlists: mocks.listSetlists,
  fetchSetlist: mocks.fetchSetlist,
  createSetlist: mocks.createSetlist,
  saveSetlist: mocks.saveSetlist,
  setSetlistArchived: mocks.setSetlistArchived,
  deleteSetlist: mocks.deleteSetlist,
  fetchSongOptions: mocks.fetchSongOptions,
  setSetlistPracticeList: mocks.setSetlistPracticeList,
}));

vi.mock('../practiceLists/api', () => ({
  listActivePracticeLists: mocks.listActivePracticeLists,
  fetchPracticeListSongIds: mocks.fetchPracticeListSongIds,
}));

vi.mock('../../lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/auth')>()),
  useAuth: () => ({ isEditor: mocks.editor, isActive: true, isAdmin: false, profile: null }),
}));

import SetlistsPage from './SetlistsPage';
import SetlistPage from './SetlistPage';
import SetlistEditPage from './SetlistEditPage';
import ProgramPage from './ProgramPage';

function song(id: string, title: string, extra: Partial<ProgramItem> = {}): ProgramItem {
  return { kind: 'song', songId: id, title, composer: null, note: null, hasScore: false, ...extra };
}
function other(kind: 'break' | 'heading', title: string | null): ProgramItem {
  return { kind, songId: null, title, composer: null, note: null, hasScore: false };
}

const detail: SetlistDetail = {
  id: 's1',
  name: 'Christmas concert',
  notes: 'Black clothes',
  archived: false,
  events: [{ id: 'e1', title: 'Concert in the church', startsAt: '2027-12-12T17:00:00Z' }],
  items: [
    other('heading', 'Part 1'),
    song('a', 'Song A', { composer: 'Composer A', hasScore: true }),
    other('break', 'Interval, 15 min'),
    song('b', 'Song B', { note: 'Solo: Alex' }),
  ],
  practiceList: null,
};

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/setlists" element={<SetlistsPage />} />
        <Route path="/setlists/new" element={<SetlistEditPage />} />
        <Route path="/setlists/:id" element={<SetlistPage />} />
        <Route path="/setlists/:id/edit" element={<SetlistEditPage />} />
        <Route path="/setlists/:id/program" element={<ProgramPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.editor = true;
  mocks.fetchSetlist.mockResolvedValue(detail);
  mocks.fetchSongOptions.mockResolvedValue([
    { id: 'a', title: 'Song A', status: 'active' },
    { id: 'b', title: 'Song B', status: 'active' },
    { id: 'c', title: 'Old song', status: 'archive' },
  ]);
  mocks.createSetlist.mockResolvedValue('new-id');
  mocks.saveSetlist.mockResolvedValue(undefined);
  mocks.setSetlistArchived.mockResolvedValue(undefined);
  mocks.deleteSetlist.mockResolvedValue(undefined);
  mocks.setSetlistPracticeList.mockResolvedValue(undefined);
  mocks.listActivePracticeLists.mockResolvedValue([]);
  mocks.fetchPracticeListSongIds.mockResolvedValue([]);
});

describe('logic', () => {
  it('moveItem moves within bounds and ignores the rest', () => {
    expect(moveItem(['a', 'b', 'c'], 1, 0)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, 5)).toEqual(['a', 'b', 'c']);
  });

  it('groupByHeading splits at headings and numbers only the songs', () => {
    const parts = groupByHeading([song('x', 'Opening'), ...detail.items]);
    expect(parts.map((p) => p.heading)).toEqual([null, 'Part 1']);
    expect(parts[0].rows.map((r) => r.number)).toEqual([1]);
    expect(parts[1].rows.map((r) => r.number)).toEqual([2, null, 3]);
  });

  it('filterSongOptions lists nothing until something is typed, current songs first', () => {
    const options = [
      { id: '1', title: 'Song old', status: 'archive' as const },
      { id: '2', title: 'Song new', status: 'active' as const },
    ];
    expect(filterSongOptions(options, ' ')).toEqual([]);
    expect(filterSongOptions(options, 'song').map((o) => o.id)).toEqual(['2', '1']);
    expect(filterSongOptions(options, 'song', new Set(), 1)).toHaveLength(1);
  });

  it('filterSongOptions puts the practice list songs first', () => {
    const options = [
      { id: '1', title: 'Song a', status: 'active' as const },
      { id: '2', title: 'Song b', status: 'archive' as const },
    ];
    expect(filterSongOptions(options, 'song', new Set(['2'])).map((o) => o.id)).toEqual(['2', '1']);
  });

  it('practiceListSuggestions keeps the list order and leaves out chosen and unknown songs', () => {
    const options = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(practiceListSuggestions(options, ['c', 'x', 'a', 'b'], new Set(['b'])).map((o) => o.id)).toEqual(['c', 'a']);
    expect(practiceListSuggestions(options, [], new Set())).toEqual([]);
  });
});

describe('SetlistsPage', () => {
  it('lists active setlists and moves archived ones to their own tab', async () => {
    mocks.listSetlists.mockResolvedValue([
      { id: 's1', name: 'Christmas concert', archived: false, songCount: 2, events: [], practiceList: { id: 'p1', name: 'Høst 2027' } },
      { id: 's2', name: 'Spring 2025', archived: true, songCount: 9, events: [], practiceList: null },
    ]);
    const user = userEvent.setup();
    renderAt('/setlists');
    expect(await screen.findByText('Christmas concert')).toBeInTheDocument();
    expect(screen.getByText(/2 sanger · Høst 2027/)).toBeInTheDocument();
    expect(screen.queryByText('Gjeldende')).not.toBeInTheDocument();
    expect(screen.queryByText('Spring 2025')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Arkiv/ }));
    expect(screen.getByText('Spring 2025')).toBeInTheDocument();
    expect(screen.getByText(/9 sanger/)).toBeInTheDocument();
  });
});

describe('SetlistPage', () => {
  it('shows the programme with headings, breaks, notes and numbered songs', async () => {
    renderAt('/setlists/s1');
    expect(await screen.findByRole('heading', { name: 'Christmas concert' })).toBeInTheDocument();
    expect(screen.getByText('Part 1')).toBeInTheDocument();
    expect(screen.getByText('Interval, 15 min')).toBeInTheDocument();
    expect(screen.getByText('Black clothes')).toBeInTheDocument();

    const songB = screen.getByRole('link', { name: /Song B/ });
    expect(songB).toHaveAttribute('href', '/songs/b');
    // The break takes no number: Song B is number 2.
    expect(within(songB).getByText('2')).toBeInTheDocument();
    expect(within(songB).getByText(/Solo: Alex/)).toBeInTheDocument();

    expect(screen.getByRole('link', { name: /Concert in the church/ })).toHaveAttribute('href', '/calendar/e1');
    expect(screen.getByRole('link', { name: 'Programvisning' })).toHaveAttribute('href', '/setlists/s1/program');
    expect(screen.getByRole('link', { name: 'Rediger' })).toBeInTheDocument();
  });

  it('hides editing from members', async () => {
    mocks.editor = false;
    renderAt('/setlists/s1');
    await screen.findByRole('heading', { name: 'Christmas concert' });
    expect(screen.queryByRole('link', { name: 'Rediger' })).not.toBeInTheDocument();
  });
});

describe('practice list and contributions', () => {
  const external: ProgramItem = {
    kind: 'external', songId: null, title: 'Kulturskolens strykere', composer: null, note: 'Two movements', hasScore: false,
  };

  it('links the practice list the setlist belongs to', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, practiceList: { id: 'p1', name: 'Høst 2027' } });
    renderAt('/setlists/s1');
    expect(await screen.findByRole('link', { name: 'Høst 2027' })).toHaveAttribute('href', '/practice-lists/p1');
  });

  it('shows a contribution in the programme without a link or number, and numbers the songs around it', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, items: [song('a', 'Song A'), external, song('b', 'Song B')] });
    renderAt('/setlists/s1');
    expect(await screen.findByText('Kulturskolens strykere')).toBeInTheDocument();
    expect(screen.getByText('Two movements')).toBeInTheDocument();
    expect(screen.getByText('Bidrag')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Kulturskolens strykere/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Song A/ })).getByText('1')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Song B/ })).getByText('2')).toBeInTheDocument();
  });

  it('shows a contribution with its note in the large programme view', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, items: [external] });
    renderAt('/setlists/s1/program');
    expect(await screen.findByText('Kulturskolens strykere')).toBeInTheDocument();
    expect(screen.getByText('Two movements')).toBeInTheDocument();
  });

  it('adds a contribution, which needs a text before it is saved', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByRole('button', { name: '+ Bidrag' }));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    expect(await screen.findByText('Bidraget må ha en tekst.')).toBeInTheDocument();
    expect(mocks.saveSetlist).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Hvem/), 'Kulturskolens strykere');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.saveSetlist).toHaveBeenCalled());
    expect(mocks.saveSetlist.mock.calls[0][2].at(-1)).toEqual({ kind: 'external', title: 'Kulturskolens strykere', note: null });
  });

  it('sends a contribution with its title and note when saving', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, items: [external] });
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.saveSetlist).toHaveBeenCalled());
    expect(mocks.saveSetlist.mock.calls[0][2]).toEqual([
      { kind: 'external', title: 'Kulturskolens strykere', note: 'Two movements' },
    ]);
  });
});

describe('ProgramPage', () => {
  it('shows the songs in large type and prints on request', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const user = userEvent.setup();
    renderAt('/setlists/s1/program');
    expect(await screen.findByText('Song A')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skriv ut' }));
    expect(print).toHaveBeenCalled();
  });
});

describe('SetlistEditPage', () => {
  it('creates a setlist for an event with a heading, songs and a break', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/new?event=e1');

    await user.type(await screen.findByLabelText('Navn'), 'Christmas concert');
    await user.click(screen.getByRole('button', { name: /Overskrift/ }));
    await user.type(screen.getByRole('textbox', { name: 'Tekst' }), 'Part 1');
    await user.type(screen.getByLabelText('Legg til sang'), 'song a');
    await user.click(screen.getByRole('button', { name: /Song A/ }));
    await user.click(screen.getByRole('button', { name: /^\+ Pause/ }));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(mocks.saveSetlist).toHaveBeenCalled());
    expect(mocks.createSetlist).toHaveBeenCalledWith('Christmas concert', null, 'e1');
    expect(mocks.saveSetlist).toHaveBeenCalledWith('new-id', { name: 'Christmas concert', notes: null }, [
      { kind: 'heading', title: 'Part 1' },
      { kind: 'song', songId: 'a', note: null },
      { kind: 'break', title: null },
    ]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/setlists/new-id'));
  });

  it('does not save a heading without text', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/new');
    await user.type(await screen.findByLabelText('Navn'), 'X');
    await user.click(screen.getByRole('button', { name: /Overskrift/ }));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    expect(await screen.findByText('Overskriften må ha en tekst.')).toBeInTheDocument();
    expect(mocks.createSetlist).not.toHaveBeenCalled();
  });

  it('saves the new order and archives the setlist', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByRole('button', { name: 'Flytt opp: Song B' }));
    await user.click(screen.getByLabelText(/Arkivert/));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(mocks.setSetlistArchived).toHaveBeenCalledWith('s1', true));
    const items = mocks.saveSetlist.mock.calls[0][2];
    expect(items.map((i: { kind: string }) => i.kind)).toEqual(['heading', 'song', 'song', 'break']);
    expect(items[2]).toEqual({ kind: 'song', songId: 'b', note: 'Solo: Alex' });
  });

  it('has no current mark any more: the practice list is what the repertoire opens', async () => {
    renderAt('/setlists/s1/edit');
    await screen.findByLabelText(/Arkivert/);
    expect(screen.queryByLabelText(/Gjeldende/)).not.toBeInTheDocument();
  });

  it('archives the setlist when asked', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByLabelText(/Arkivert/));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.setSetlistArchived).toHaveBeenCalledWith('s1', true));
  });

  it('saves without touching the archive mark when it did not change', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.saveSetlist).toHaveBeenCalled());
    expect(mocks.setSetlistArchived).not.toHaveBeenCalled();
  });

  it('asks before deleting', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.click(await screen.findByRole('button', { name: 'Slett' }));
    expect(mocks.deleteSetlist).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.click(within(dialog).getByRole('button', { name: 'Slett', hidden: true }));
    await waitFor(() => expect(mocks.deleteSetlist).toHaveBeenCalledWith('s1'));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/setlists'));
  });
});

describe('SetlistEditPage with practice lists', () => {
  beforeEach(() => {
    mocks.listActivePracticeLists.mockResolvedValue([
      { id: 'p0', name: 'Vår 2027', isCurrent: false },
      { id: 'p1', name: 'Høst 2027', isCurrent: true },
    ]);
    mocks.fetchPracticeListSongIds.mockImplementation(async (id: string) => (id === 'p1' ? ['c', 'a'] : []));
  });

  it('starts a new setlist in the current practice list and offers its songs before any search', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/new');

    expect(await screen.findByRole('combobox', { name: 'Øveliste' })).toHaveValue('p1');
    await waitFor(() => expect(mocks.fetchPracticeListSongIds).toHaveBeenCalledWith('p1'));
    const offered = await screen.findAllByRole('button', { name: /Øvelisten/ });
    expect(offered.map((b) => b.textContent)).toEqual(['Old songØvelistenArkiv+', 'Song AØvelisten+']);

    await user.click(offered[1]);
    expect(screen.getAllByRole('button', { name: /Øvelisten/ }).map((b) => b.textContent)).toEqual(['Old songØvelistenArkiv+']);
    await user.type(screen.getByLabelText('Navn'), 'Autumn concert');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(mocks.setSetlistPracticeList).toHaveBeenCalledWith('new-id', 'p1'));
    expect(mocks.saveSetlist.mock.calls[0][2]).toEqual([{ kind: 'song', songId: 'a', note: null }]);
  });

  it('lists the practice list songs first when searching', async () => {
    const user = userEvent.setup();
    renderAt('/setlists/new');
    await waitFor(() => expect(mocks.fetchPracticeListSongIds).toHaveBeenCalledWith('p1'));
    await user.type(await screen.findByLabelText('Legg til sang'), 'song');
    expect(screen.getAllByRole('button', { name: /song/i }).map((b) => b.textContent)).toEqual([
      'Old songØvelistenArkiv+',
      'Song AØvelisten+',
      'Song B+',
    ]);
  });

  it('keeps an archived linked practice list when saving', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, practiceList: { id: 'old', name: 'Høst 2026' } });
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');

    const select = await screen.findByRole('combobox', { name: 'Øveliste' });
    expect(select).toHaveValue('old');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.saveSetlist).toHaveBeenCalled());
    expect(mocks.setSetlistPracticeList).not.toHaveBeenCalled();
  });

  it('unlinks the practice list when Ingen is chosen', async () => {
    mocks.fetchSetlist.mockResolvedValue({ ...detail, practiceList: { id: 'old', name: 'Høst 2026' } });
    const user = userEvent.setup();
    renderAt('/setlists/s1/edit');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Øveliste' }), 'Ingen');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));
    await waitFor(() => expect(mocks.setSetlistPracticeList).toHaveBeenCalledWith('s1', null));
  });

  it('still works when the practice lists cannot be loaded', async () => {
    mocks.listActivePracticeLists.mockRejectedValue(new Error('offline'));
    renderAt('/setlists/new');
    expect(await screen.findByRole('combobox', { name: 'Øveliste' })).toHaveValue('');
    expect(screen.getByLabelText('Navn')).toBeInTheDocument();
  });
});
