import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import PracticeListEditPage from './PracticeListEditPage';

const mocks = vi.hoisted(() => ({
  createPracticeList: vi.fn(),
  fetchPracticeList: vi.fn(),
  savePracticeList: vi.fn(),
  setPracticeListArchived: vi.fn(),
  setCurrentPracticeList: vi.fn(),
  deletePracticeList: vi.fn(),
  fetchSongOptions: vi.fn(),
}));

vi.mock('./api', () => ({
  createPracticeList: mocks.createPracticeList,
  fetchPracticeList: mocks.fetchPracticeList,
  savePracticeList: mocks.savePracticeList,
  setPracticeListArchived: mocks.setPracticeListArchived,
  setCurrentPracticeList: mocks.setCurrentPracticeList,
  deletePracticeList: mocks.deletePracticeList,
}));

vi.mock('../setlists/api', () => ({
  fetchSongOptions: mocks.fetchSongOptions,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/practice-lists" element={<p>all lists</p>} />
        <Route path="/practice-lists/new" element={<PracticeListEditPage />} />
        <Route path="/practice-lists/:id/edit" element={<PracticeListEditPage />} />
        <Route path="/practice-lists/:id" element={<p>view</p>} />
      </Routes>
    </MemoryRouter>
  );
}

async function addSong(user: ReturnType<typeof userEvent.setup>, search: string, title: string) {
  await user.type(screen.getByRole('searchbox', { name: 'Legg til sang' }), search);
  await user.click(screen.getByRole('button', { name: title }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createPracticeList.mockResolvedValue('new-id');
  mocks.fetchPracticeList.mockResolvedValue({
    id: 'pl1',
    name: 'Høst 2027',
    notes: null,
    archived: false,
    isCurrent: true,
    songs: [{ id: 'id-vaarsoeg', title: 'Vårsøg', composer: null, hasScore: false }],
    setlists: [],
  });
  mocks.savePracticeList.mockResolvedValue(undefined);
  mocks.setPracticeListArchived.mockResolvedValue(undefined);
  mocks.setCurrentPracticeList.mockResolvedValue(undefined);
  mocks.deletePracticeList.mockResolvedValue(undefined);
  mocks.fetchSongOptions.mockResolvedValue([
    { id: 'id-vaarsoeg', title: 'Vårsøg', status: 'active' },
    { id: 'id-deepriver', title: 'Deep River', status: 'active' },
  ]);
});

describe('PracticeListEditPage', () => {
  it('creates a practice list with the songs in the order they were added', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/new');

    await user.type(await screen.findByRole('textbox', { name: 'Navn' }), 'Vår 2028');
    await addSong(user, 'vår', 'Vårsøg');
    await addSong(user, 'deep', 'Deep River');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(screen.getByText('view')).toBeInTheDocument());
    expect(mocks.createPracticeList).toHaveBeenCalledWith('Vår 2028', null);
    expect(mocks.savePracticeList).toHaveBeenCalledWith('new-id', { name: 'Vår 2028', notes: null }, ['id-vaarsoeg', 'id-deepriver']);
    expect(mocks.setCurrentPracticeList).not.toHaveBeenCalled();
  });

  it('saves the songs in the new order after moving one up', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/new');

    await user.type(await screen.findByRole('textbox', { name: 'Navn' }), 'Vår 2028');
    await addSong(user, 'vår', 'Vårsøg');
    await addSong(user, 'deep', 'Deep River');
    await user.click(screen.getByRole('button', { name: 'Flytt opp: Deep River' }));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() =>
      expect(mocks.savePracticeList).toHaveBeenCalledWith('new-id', { name: 'Vår 2028', notes: null }, ['id-deepriver', 'id-vaarsoeg'])
    );
  });

  it('shows the required message and saves nothing without a name', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/new');

    await user.click(await screen.findByRole('button', { name: 'Lagre' }));

    expect(screen.getByText('Navn må fylles ut.')).toBeInTheDocument();
    expect(mocks.createPracticeList).not.toHaveBeenCalled();
    expect(mocks.savePracticeList).not.toHaveBeenCalled();
  });

  it('makes a new list current when the box is ticked', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/new');

    await user.type(await screen.findByRole('textbox', { name: 'Navn' }), 'Vår 2028');
    await user.click(screen.getByRole('checkbox', { name: 'Gjeldende (åpnes først i repertoaret)' }));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(mocks.setCurrentPracticeList).toHaveBeenCalledWith('new-id', true));
  });

  it('does not offer a song that is already on the list', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/pl1/edit');

    expect(await screen.findByText('Vårsøg')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Legg til sang' }), 'vår');
    expect(screen.queryByRole('button', { name: 'Vårsøg' })).not.toBeInTheDocument();
    expect(screen.getByText('Ingen sanger funnet.')).toBeInTheDocument();
  });

  it('archives a current list, which also stops it being current', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/pl1/edit');

    const current = await screen.findByRole('checkbox', { name: 'Gjeldende (åpnes først i repertoaret)' });
    expect(current).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Arkivert (vises ikke i repertoaret)' }));
    expect(current).not.toBeChecked();
    expect(current).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => expect(mocks.setPracticeListArchived).toHaveBeenCalledWith('pl1', true));
    expect(mocks.savePracticeList).toHaveBeenCalledWith('pl1', { name: 'Høst 2027', notes: null }, ['id-vaarsoeg']);
    expect(mocks.setCurrentPracticeList).not.toHaveBeenCalled();
  });

  it('deletes the list after confirming', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists/pl1/edit');

    await user.click(await screen.findByRole('button', { name: 'Slett øvelisten' }));
    expect(screen.getByText('Slette øvelisten? Sangene og settlistene blir ikke slettet.')).toBeInTheDocument();
    expect(mocks.deletePracticeList).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole('button', { name: 'Slett øvelisten' });
    await user.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(mocks.deletePracticeList).toHaveBeenCalledWith('pl1'));
    expect(await screen.findByText('all lists')).toBeInTheDocument();
  });
});
