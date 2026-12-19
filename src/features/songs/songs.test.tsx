import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import SongsPage from './SongsPage';
import SongPage from './SongPage';
import * as api from './api';
import type { SongDetail, SongListItem } from './api';
import * as files from '../../lib/files';

vi.mock('./api', () => ({
  listSongs: vi.fn(),
  getSong: vi.fn(),
  setSongsStatus: vi.fn(),
}));

const listApi = vi.hoisted(() => ({
  listActivePracticeLists: vi.fn(),
  fetchPracticeList: vi.fn(),
  addSongsToPracticeList: vi.fn(),
}));
vi.mock('../practiceLists/api', () => listApi);

vi.mock('../../lib/files', () => ({
  getFileLink: vi.fn(),
}));

// Role used by the mocked auth hook; each test sets it before rendering
const authState = vi.hoisted(() => ({
  role: 'member' as 'member' | 'editor' | 'admin',
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => {
    const role = authState.role;
    return {
      session: null,
      user: { id: 'user-1' },
      profile: { id: 'user-1', role, status: 'active' },
      loading: false,
      isActive: true,
      isEditor: role === 'editor' || role === 'admin',
      isAdmin: role === 'admin',
      signInWithProvider: vi.fn(),
      signInWithEmail: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
    };
  },
}));

const mockSongs: SongListItem[] = [
  {
    id: 's1',
    title: 'Åpen vei',
    composer: 'Ola Nordmann',
    arranger: 'Kari Nordmann',
    language: 'no',
    status: 'active',
    lyrics: null,
    notes: null,
    updated_at: '2024-01-01',
    created_at: '2024-01-01',
    fileKinds: ['score', 'audio'],
  },
  {
    id: 's2',
    title: 'Zebra',
    composer: 'Lars Lång',
    arranger: null,
    language: 'sv',
    status: 'active',
    lyrics: 'Sangtekst her',
    notes: null,
    updated_at: '2024-01-01',
    created_at: '2024-01-01',
    fileKinds: ['score'],
  },
  {
    id: 's3',
    title: 'Are',
    composer: 'Erik Ågren',
    arranger: null,
    language: 'no',
    status: 'active',
    lyrics: null,
    notes: null,
    updated_at: '2024-01-01',
    created_at: '2024-01-01',
    fileKinds: [],
  },
];

const mockUpcomingSongs: SongListItem[] = [
  {
    id: 's4',
    title: 'Fremtidig sang',
    composer: 'Komponist',
    arranger: null,
    language: 'no',
    status: 'upcoming',
    lyrics: null,
    notes: null,
    updated_at: '2024-01-01',
    created_at: '2024-01-01',
    fileKinds: [],
  },
];

const mockSongDetail: SongDetail = {
  song: {
    id: 's1',
    title: 'Test Song',
    composer: 'Test Composer',
    arranger: 'Test Arranger',
    language: 'no',
    status: 'active',
    lyrics: 'Sangtekst\nmeer linjer',
    notes: 'Editor remarks',
    updated_at: '2024-01-01',
    created_at: '2024-01-01',
  },
  files: [
    {
      id: 'f1',
      created_at: '2024-01-01',
      song_id: 's1',
      kind: 'score',
      voice_part: null,
      r2_key: 'test-score.pdf',
      filename: 'Score.pdf',
      mime: 'application/pdf',
      size_bytes: 1000000,
      uploaded_by: 'user-1',
    },
    {
      id: 'f2',
      created_at: '2024-01-01',
      song_id: 's1',
      kind: 'audio',
      voice_part: 'T1',
      r2_key: 'test-audio.mp3',
      filename: 'Track.mp3',
      mime: 'audio/mpeg',
      size_bytes: 5000000,
      uploaded_by: 'user-1',
    },
    {
      id: 'f3',
      created_at: '2024-01-01',
      song_id: 's1',
      kind: 'other',
      voice_part: null,
      r2_key: 'test-other.pdf',
      filename: 'Other.pdf',
      mime: 'application/pdf',
      size_bytes: 500000,
      uploaded_by: 'user-1',
    },
  ],
};

function renderSongsPage(path = '/songs') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/songs" element={<SongsPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function renderSongPage() {
  return render(
    <MemoryRouter initialEntries={['/songs/s1']}>
      <Routes>
        <Route path="/songs/:id" element={<SongPage />} />
      </Routes>
    </MemoryRouter>
  );
}

// Song rows in the list: links to /songs/<id> (not /songs/new)
function songLinks(): HTMLElement[] {
  return screen
    .getAllByRole('link')
    .filter((link) => /^\/songs\/s\d+$/.test(link.getAttribute('href') ?? ''));
}

function songTitles(): string[] {
  return songLinks().map((link) => link.textContent ?? '');
}

function findSongLink(title: string): Promise<HTMLElement> {
  return screen.findByRole('link', { name: new RegExp(`^${title}`) });
}

describe('songs', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listApi.listActivePracticeLists.mockResolvedValue([]);
    authState.role = 'member';
    vi.spyOn(window, 'open').mockImplementation(() => null);
  });

  describe('SongsPage', () => {
    it('calls listSongs with active first', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();

      await waitFor(() => {
        expect(api.listSongs).toHaveBeenNthCalledWith(1, 'active');
      });
    });

    it('shows only upcoming songs after clicking the Kommende tab', async () => {
      vi.mocked(api.listSongs).mockImplementation(async (status) =>
        status === 'upcoming' ? mockUpcomingSongs : mockSongs
      );
      renderSongsPage();

      await findSongLink('Zebra');
      await userEvent.click(screen.getByRole('tab', { name: 'Kommende' }));

      await waitFor(() => {
        expect(api.listSongs).toHaveBeenLastCalledWith('upcoming');
      });
      expect(await screen.findByText('Fremtidig sang')).toBeInTheDocument();
      expect(screen.queryByText('Zebra')).not.toBeInTheDocument();
    });

    it('filters by title and by composer in the search field', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();
      await findSongLink('Zebra');

      const searchInput = screen.getByLabelText('Søk i repertoaret');

      await userEvent.type(searchInput, 'zebra');
      await waitFor(() => {
        expect(songTitles()).toHaveLength(1);
      });
      expect(songTitles()[0]).toMatch(/^Zebra/);

      await userEvent.clear(searchInput);
      await userEvent.type(searchInput, 'ågren');
      await waitFor(() => {
        expect(songTitles()).toHaveLength(1);
      });
      expect(songTitles()[0]).toMatch(/^Are/);
    });

    it('shows Ingen treff. for non-matching search', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();
      await findSongLink('Zebra');

      await userEvent.type(screen.getByLabelText('Søk i repertoaret'), 'nonexistent');

      expect(await screen.findByText('Ingen treff.')).toBeInTheDocument();
    });

    it('sorts songs with Norwegian collation (Å after Z)', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();
      await findSongLink('Åpen vei');

      const titles = songTitles();
      expect(titles).toHaveLength(3);
      expect(titles[0]).toMatch(/^Are/);
      expect(titles[1]).toMatch(/^Zebra/);
      expect(titles[2]).toMatch(/^Åpen vei/);
    });

    describe('selecting several songs', () => {
      async function startSelecting() {
        vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
        authState.role = 'editor';
        renderSongsPage();
        await userEvent.click(await screen.findByRole('button', { name: 'Velg flere' }));
      }

      it('is not offered to a member', async () => {
        vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
        renderSongsPage();
        await findSongLink('Zebra');
        expect(screen.queryByRole('button', { name: 'Velg flere' })).toBeNull();
      });

      it('moves the chosen songs to another tab and reloads the list', async () => {
        vi.mocked(api.setSongsStatus).mockResolvedValue(undefined);
        await startSelecting();
        expect(songLinks()).toHaveLength(0);

        const move = screen.getByRole('button', { name: 'Flytt til Arkiv' });
        expect(move).toBeDisabled();
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByLabelText('Are'));
        expect(screen.getByText('2 valgt')).toBeInTheDocument();

        await userEvent.click(move);
        expect(api.setSongsStatus).toHaveBeenCalledWith(['s2', 's3'], 'archive');
        expect(await screen.findByText('2 sanger flyttet.')).toBeInTheDocument();
        expect(api.listSongs).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(songLinks()).toHaveLength(3));
      });

      it('offers only the other tabs', async () => {
        await startSelecting();
        expect(screen.queryByRole('button', { name: 'Flytt til Aktive' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Flytt til Kommende' })).toBeInTheDocument();
      });

      it('selects every song the search shows', async () => {
        vi.mocked(api.setSongsStatus).mockResolvedValue(undefined);
        await startSelecting();
        await userEvent.click(screen.getByRole('button', { name: 'Velg alle' }));
        expect(screen.getByText('3 valgt')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Ferdig' }));
        await userEvent.click(screen.getByRole('button', { name: 'Velg flere' }));
        await userEvent.type(screen.getByLabelText('Søk i repertoaret'), 'Zeb');
        await userEvent.click(screen.getByRole('button', { name: 'Velg alle' }));
        expect(screen.getByText('1 valgt')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Flytt til Kommende' }));
        expect(api.setSongsStatus).toHaveBeenCalledWith(['s2'], 'upcoming');
      });

      it('keeps the selection when moving fails', async () => {
        vi.mocked(api.setSongsStatus).mockRejectedValue(new Error('nope'));
        await startSelecting();
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByRole('button', { name: 'Flytt til Arkiv' }));
        expect(await screen.findByText('Kunne ikke flytte sangene.')).toBeInTheDocument();
        expect(screen.getByLabelText('Zebra')).toBeChecked();
      });

      it('adds the chosen songs to the current practice list, or another one', async () => {
        listApi.listActivePracticeLists.mockResolvedValue([
          { id: 'pl1', name: 'Vår 2027', isCurrent: false },
          { id: 'pl2', name: 'Høst 2027', isCurrent: true },
        ]);
        listApi.addSongsToPracticeList.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
        vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
        authState.role = 'editor';
        renderSongsPage('/songs?list=all');
        await userEvent.click(await screen.findByRole('button', { name: 'Velg flere' }));

        const add = screen.getByRole('button', { name: 'Legg til i øveliste' });
        expect(add).toBeDisabled();
        expect(screen.getByRole('combobox', { name: 'Øveliste' })).toHaveValue('pl2');
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByLabelText('Are'));
        await userEvent.click(add);
        expect(listApi.addSongsToPracticeList).toHaveBeenCalledWith('pl2', ['s2', 's3']);
        expect(await screen.findByText('2 sanger lagt til i «Høst 2027».')).toBeInTheDocument();
        expect(screen.queryByRole('checkbox')).toBeNull();

        await userEvent.click(screen.getByRole('button', { name: 'Velg flere' }));
        await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Øveliste' }), 'pl1');
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByRole('button', { name: 'Legg til i øveliste' }));
        expect(listApi.addSongsToPracticeList).toHaveBeenLastCalledWith('pl1', ['s2']);
        expect(await screen.findByText('Sangene er allerede i «Vår 2027».')).toBeInTheDocument();
      });

      it('keeps the selection when adding to a practice list fails', async () => {
        listApi.listActivePracticeLists.mockResolvedValue([{ id: 'pl1', name: 'Vår 2027', isCurrent: false }]);
        listApi.addSongsToPracticeList.mockRejectedValue(new Error('nope'));
        await startSelecting();
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByRole('button', { name: 'Legg til i øveliste' }));
        expect(await screen.findByText('Kunne ikke legge sangene til i øvelisten.')).toBeInTheDocument();
        expect(screen.getByLabelText('Zebra')).toBeChecked();
      });

      it('offers no practice list button when the choir has no active lists', async () => {
        await startSelecting();
        expect(screen.queryByRole('button', { name: 'Legg til i øveliste' })).toBeNull();
      });

      it('goes back to links with Ferdig', async () => {
        await startSelecting();
        await userEvent.click(screen.getByLabelText('Zebra'));
        await userEvent.click(screen.getByRole('button', { name: 'Ferdig' }));
        expect(songLinks()).toHaveLength(3);
        expect(screen.queryByRole('checkbox')).toBeNull();
      });
    });

    it('does not show + Ny sang for a member', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();
      await findSongLink('Zebra');

      expect(screen.queryByRole('link', { name: '+ Ny sang' })).not.toBeInTheDocument();
    });

    it('shows + Ny sang linking to /songs/new for an editor', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      authState.role = 'editor';
      renderSongsPage();

      const newSongLink = await screen.findByRole('link', { name: '+ Ny sang' });
      expect(newSongLink).toHaveAttribute('href', '/songs/new');
    });

    it('shows score and audio icons for a song that has them', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();

      const link = await findSongLink('Åpen vei');
      expect(within(link).getByRole('img', { name: 'Har noten' })).toBeInTheDocument();
      expect(within(link).getByRole('img', { name: 'Har lydfiler' })).toBeInTheDocument();
      expect(within(link).queryByRole('img', { name: 'Har sangtekst' })).not.toBeInTheDocument();
    });

    it('shows lyrics icon for a song with lyrics', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();

      const link = await findSongLink('Zebra');
      expect(within(link).getByRole('img', { name: 'Har sangtekst' })).toBeInTheDocument();
    });

    it('shows no icons for a song without files or lyrics', async () => {
      vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
      renderSongsPage();

      const link = await findSongLink('Are');
      expect(within(link).queryAllByRole('img')).toHaveLength(0);
    });
  });

  describe('SongPage', () => {
    it('shows the sections with their content', async () => {
      vi.mocked(api.getSong).mockResolvedValue(mockSongDetail);

      const { container } = renderSongPage();

      expect(await screen.findByRole('heading', { name: 'Noter og tekster' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Lydfiler' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Andre filer' })).toBeInTheDocument();

      expect(screen.getByRole('link', { name: /^Score/ })).toHaveAttribute(
        'href',
        '/songs/s1/scores/f1'
      );
      expect(container.querySelector('[data-audio-section]')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Åpne sangtekst/ })).toHaveAttribute(
        'href',
        '/songs/s1/lyrics'
      );
    });

    it('says so when the song has no lyrics, scores or lyrics files', async () => {
      vi.mocked(api.getSong).mockResolvedValue({
        song: { ...mockSongDetail.song, lyrics: null },
        files: [],
      });
      renderSongPage();

      expect(await screen.findByRole('heading', { name: 'Noter og tekster' })).toBeInTheDocument();
      expect(screen.getByText('Ingen noter eller tekster ennå.')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Åpne sangtekst/ })).not.toBeInTheDocument();
    });

    it('shows Rediger only for an editor', async () => {
      vi.mocked(api.getSong).mockResolvedValue(mockSongDetail);
      renderSongPage();

      expect(await screen.findByRole('heading', { name: 'Noter og tekster' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Rediger' })).not.toBeInTheDocument();
    });

    it('shows a Rediger link to /songs/s1/edit for an editor', async () => {
      vi.mocked(api.getSong).mockResolvedValue(mockSongDetail);
      authState.role = 'editor';
      renderSongPage();

      const editLink = await screen.findByRole('link', { name: 'Rediger' });
      expect(editLink).toHaveAttribute('href', '/songs/s1/edit');
    });

    it('shows Sangen finnes ikke. when the song is not found', async () => {
      vi.mocked(api.getSong).mockResolvedValue(null);
      renderSongPage();

      expect(await screen.findByText('Sangen finnes ikke.')).toBeInTheDocument();
    });

    it('opens a lyrics PDF in the score viewer, like a score', async () => {
      vi.mocked(api.getSong).mockResolvedValue({
        song: { ...mockSongDetail.song, lyrics: null },
        files: [{ ...mockSongDetail.files[0]!, id: 'f9', kind: 'lyrics', filename: 'Tekst.pdf' }],
      });
      renderSongPage();

      const link = await screen.findByRole('link', { name: /Tekst/ });
      expect(link).toHaveAttribute('href', '/songs/s1/scores/f9');
      expect(link).toHaveTextContent('Sangtekst');
      expect(screen.queryByRole('link', { name: /Åpne sangtekst/ })).not.toBeInTheDocument();
    });

    it('opens a lyrics file that is not a PDF through a file link', async () => {
      vi.mocked(api.getSong).mockResolvedValue({
        song: { ...mockSongDetail.song, lyrics: null },
        files: [
          { ...mockSongDetail.files[0]!, id: 'f9', kind: 'lyrics', filename: 'Tekst.jpg', mime: 'image/jpeg' },
        ],
      });
      vi.mocked(files.getFileLink).mockResolvedValue('https://example.com/lyrics');
      renderSongPage();

      await userEvent.click(await screen.findByRole('button', { name: 'Åpne' }));
      await waitFor(() => expect(files.getFileLink).toHaveBeenCalledWith('f9'));
    });

    it('lists scores and lyrics files together by name, each marked with its kind', async () => {
      vi.mocked(api.getSong).mockResolvedValue({
        song: { ...mockSongDetail.song, lyrics: null },
        files: [
          { ...mockSongDetail.files[0]!, id: 'fb', kind: 'score', filename: 'B Note.pdf' },
          { ...mockSongDetail.files[0]!, id: 'fa', kind: 'lyrics', filename: 'A Tekst.pdf' },
        ],
      });
      renderSongPage();

      const section = (await screen.findByRole('heading', { name: 'Noter og tekster' })).closest('section')!;
      const links = within(section).getAllByRole('link');
      expect(links.map((l) => l.getAttribute('href'))).toEqual(['/songs/s1/scores/fa', '/songs/s1/scores/fb']);
      expect(links[0]).toHaveTextContent('Sangtekst');
      expect(links[1]).toHaveTextContent('Noter');
    });

    it('asks for a file link when downloading an other file', async () => {
      vi.mocked(api.getSong).mockResolvedValue(mockSongDetail);
      vi.mocked(files.getFileLink).mockResolvedValue('https://example.com/download');
      renderSongPage();

      const downloadButton = await screen.findByRole('button', { name: 'Last ned' });
      await userEvent.click(downloadButton);

      await waitFor(() => {
        expect(files.getFileLink).toHaveBeenCalledWith('f3');
      });
      await waitFor(() => {
        expect(window.open).toHaveBeenCalledWith(
          'https://example.com/download',
          '_blank',
          'noopener'
        );
      });
    });
  });
});

describe('repertoire practice list chips', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    authState.role = 'member';
    vi.mocked(api.listSongs).mockResolvedValue(mockSongs);
    listApi.listActivePracticeLists.mockResolvedValue([{ id: 'pl1', name: 'Autumn 2027', isCurrent: false }]);
    listApi.fetchPracticeList.mockResolvedValue({
      id: 'pl1',
      name: 'Autumn 2027',
      notes: null,
      archived: false,
      isCurrent: false,
      setlists: [],
      songs: [
        { id: 's2', title: 'Zebra', composer: null, hasScore: false },
        { id: 's1', title: 'Åpen vei', composer: null, hasScore: true },
      ],
    });
  });

  it('shows a chip per active practice list and its songs in order', async () => {
    const user = userEvent.setup();
    renderSongsPage();

    const nav = await screen.findByRole('navigation', { name: 'Sanger og øvelister' });
    expect(within(nav).getByRole('link', { name: 'Alle sanger' })).toHaveAttribute('aria-current', 'page');
    await user.click(within(nav).getByRole('link', { name: 'Autumn 2027' }));

    await waitFor(() => expect(listApi.fetchPracticeList).toHaveBeenCalledWith('pl1'));
    expect(await screen.findByRole('link', { name: 'Åpne øvelisten' })).toHaveAttribute('href', '/practice-lists/pl1');
    expect(songTitles()).toEqual(['1Zebra', '2Åpen veiNoter']);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('opens the current practice list first, and «Alle sanger» shows every song', async () => {
    listApi.listActivePracticeLists.mockResolvedValue([
      { id: 'pl0', name: 'Spring', isCurrent: false },
      { id: 'pl1', name: 'Autumn 2027', isCurrent: true },
    ]);
    const user = userEvent.setup();
    renderSongsPage();

    const nav = await screen.findByRole('navigation', { name: 'Sanger og øvelister' });
    expect(within(nav).getAllByRole('link').map((l) => l.textContent)).toEqual(['Alle sanger', 'Autumn 2027', 'Spring']);
    expect(within(nav).getByRole('link', { name: 'Autumn 2027' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => expect(listApi.fetchPracticeList).toHaveBeenCalledWith('pl1'));
    expect(await screen.findByRole('link', { name: 'Åpne øvelisten' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Alle sanger' }));
    expect(await screen.findByRole('tab', { name: 'Aktive' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Sanger og øvelister' })).getByRole('link', { name: 'Alle sanger' }))
      .toHaveAttribute('aria-current', 'page');
    expect(listApi.fetchPracticeList).toHaveBeenCalledTimes(1);
  });

  it('shows every song with ?list=all even when a list is current', async () => {
    listApi.listActivePracticeLists.mockResolvedValue([{ id: 'pl1', name: 'Autumn 2027', isCurrent: true }]);
    renderSongsPage('/songs?list=all');
    expect(await screen.findByRole('tab', { name: 'Aktive' })).toBeInTheDocument();
    expect(listApi.fetchPracticeList).not.toHaveBeenCalled();
  });

  it('shows all songs when the practice lists cannot be loaded', async () => {
    listApi.listActivePracticeLists.mockRejectedValue(new Error('offline'));
    renderSongsPage();
    expect(await screen.findByRole('tab', { name: 'Aktive' })).toBeInTheDocument();
  });

  it('links to the practice lists and setlists from the page header', async () => {
    renderSongsPage();
    expect(await screen.findByRole('link', { name: 'Øvelister' })).toHaveAttribute('href', '/practice-lists');
    expect(screen.getByRole('link', { name: 'Settlister' })).toHaveAttribute('href', '/setlists');
  });
});
