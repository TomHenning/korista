import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Song, SongFile } from '../../types/db';
import * as api from './editApi';
import * as files from '../../lib/files';
import SongEditPage from './SongEditPage';
import LyricsEditPage from './LyricsEditPage';
import { FileUpload, guessKind } from './FileUpload';
import { tagLines, tagName, untag } from './VoiceTagBar';

vi.mock('./editApi', () => ({
  getSongForEdit: vi.fn(),
  listSongFiles: vi.fn(),
  saveSong: vi.fn(),
  saveLyrics: vi.fn(),
  deleteSong: vi.fn(),
}));

vi.mock('../../lib/files', () => ({
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
  replaceFile: vi.fn(),
}));

const mockSong: Song = {
  id: 's1',
  created_at: '2024-01-01T00:00:00Z',
  title: 'Sang A',
  composer: 'Komponist 1',
  arranger: null,
  language: 'Norwegian',
  status: 'active',
  lyrics: null,
  notes: null,
  updated_at: '2024-01-01T00:00:00Z',
};

const mockFile: SongFile = {
  id: 'f1',
  created_at: '2024-01-01T00:00:00Z',
  song_id: 's1',
  kind: 'score',
  voice_part: null,
  r2_key: 'test-key',
  filename: 'noter.pdf',
  mime: 'application/pdf',
  size_bytes: 1024,
  uploaded_by: 'user1',
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/songs/new" element={<SongEditPage />} />
        <Route path="/songs/:id/edit" element={<SongEditPage />} />
        <Route path="/songs/:id/lyrics/edit" element={<LyricsEditPage />} />
        <Route path="/songs/:id/lyrics" element={<p>Tekstside</p>} />
        <Route path="/songs/:id" element={<p>Sangside</p>} />
        <Route path="/songs" element={<p>Sangliste</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getSongForEdit).mockResolvedValue(mockSong);
  vi.mocked(api.listSongFiles).mockResolvedValue([]);
  vi.mocked(api.deleteSong).mockResolvedValue(undefined);
  vi.mocked(files.deleteFile).mockResolvedValue(undefined);
});

describe('SongEditPage validation', () => {
  it('shows an error and does not save when the title is empty', async () => {
    renderAt('/songs/new');

    await userEvent.click(screen.getByRole('button', { name: 'Lagre' }));

    expect(screen.getByText('Tittel er påkrevd')).toBeInTheDocument();
    expect(api.saveSong).not.toHaveBeenCalled();
  });
});

describe('SongEditPage create and edit', () => {
  it('creates a song and reopens it in the editor for uploading files', async () => {
    vi.mocked(api.saveSong).mockResolvedValue({ ...mockSong, id: 'abc', title: 'Ny sang' });
    renderAt('/songs/new');

    await userEvent.type(screen.getByLabelText('Tittel'), 'Ny sang');
    await userEvent.click(screen.getByRole('button', { name: 'Lagre' }));

    expect(api.saveSong).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Ny sang', id: undefined }),
    );
    await waitFor(() => expect(api.getSongForEdit).toHaveBeenCalledWith('abc'));
    expect(await screen.findByLabelText('Velg filer')).toBeInTheDocument();
  });

  it('explains on a new song that files come after saving', () => {
    renderAt('/songs/new');
    expect(
      screen.getByText('Du kan skrive sangteksten og laste opp noter og lydfiler når sangen er lagret.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Sangtekst')).toBeNull();
    expect(screen.queryByLabelText('Velg filer')).toBeNull();
  });

  it('loads the song into the form in edit mode', async () => {
    renderAt('/songs/s1/edit');

    expect(await screen.findByLabelText('Tittel')).toHaveValue('Sang A');
    expect(api.getSongForEdit).toHaveBeenCalledWith('s1');
  });
});

describe('the lyrics on a page of their own', () => {
  it('links from the song editor, with the first line as a preview', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: '\n# [**Vers** en]{T1}\nto' });
    renderAt('/songs/s1/edit');
    const link = await screen.findByRole('link', { name: /Rediger sangtekst/ });
    expect(link).toHaveAttribute('href', '/songs/s1/lyrics/edit');
    expect(link).toHaveTextContent('Vers en');
    expect(screen.queryByLabelText('Sangtekst')).toBeNull();
  });

  it('leaves the lyrics out when the song is saved', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: 'Vers en' });
    vi.mocked(api.saveSong).mockResolvedValue(mockSong);
    renderAt('/songs/s1/edit');
    await waitFor(() => expect(screen.getByLabelText('Tittel')).toHaveValue('Sang A'));
    await userEvent.click(screen.getByRole('button', { name: 'Lagre' }));
    expect(vi.mocked(api.saveSong).mock.calls[0][0]).not.toHaveProperty('lyrics');
  });

  it('saves the lyrics and shows them', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: 'Vers en' });
    vi.mocked(api.saveLyrics).mockResolvedValue(undefined);
    renderAt('/songs/s1/lyrics/edit');
    const lyrics = await screen.findByLabelText('Sangtekst');
    expect(screen.getByText('Sang A')).toBeInTheDocument();
    await userEvent.type(lyrics, '\nVers to');
    await userEvent.click(screen.getByRole('button', { name: 'Lagre' }));
    expect(api.saveLyrics).toHaveBeenCalledWith('s1', 'Vers en\nVers to');
    expect(await screen.findByText('Tekstside')).toBeInTheDocument();
  });

  it('keeps the text when saving fails', async () => {
    vi.mocked(api.saveLyrics).mockRejectedValue(new Error('nope'));
    renderAt('/songs/s1/lyrics/edit');
    await userEvent.type(await screen.findByLabelText('Sangtekst'), 'Ny tekst');
    await userEvent.click(screen.getByRole('button', { name: 'Lagre' }));
    expect(await screen.findByText('Kunne ikke lagre sangen')).toBeInTheDocument();
    expect(screen.getByLabelText('Sangtekst')).toHaveValue('Ny tekst');
  });
});

describe('voice tags in the lyrics', () => {
  it('tags each line on its own and removes tags again', () => {
    expect(tagLines('en\n\nto', ['T1', 'B1'])).toBe('[en]{T1+B1}\n\n[to]{T1+B1}');
    expect(untag('[en]{T1+B1} og [to]{T}')).toBe('en og to');
    expect(untag('[hei]{@Per} og [alle]{@publikum}')).toBe('hei og alle');
    expect(tagName('  [Per] {og}\nPål ')).toBe('Per ogPål');
  });

  it('marks the selected lyrics for the chosen parts', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: 'Alle synger\nbare tenor' });
    renderAt('/songs/s1/lyrics/edit');
    const lyrics = (await screen.findByLabelText('Sangtekst')) as HTMLTextAreaElement;
    await waitFor(() => expect(lyrics).toHaveValue('Alle synger\nbare tenor'));

    const apply = screen.getByRole('button', { name: 'Merk markert tekst' });
    expect(apply).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: '2. tenor' }));
    await userEvent.click(screen.getByRole('checkbox', { name: '1. tenor' }));

    lyrics.setSelectionRange(12, 22);
    await userEvent.click(apply);
    expect(lyrics).toHaveValue('Alle synger\n[bare tenor]{T1+T2}');
    // The next passage starts from no parts
    expect(screen.getByRole('checkbox', { name: '1. tenor' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: '2. tenor' })).not.toBeChecked();
    expect(apply).toBeDisabled();

    lyrics.setSelectionRange(0, lyrics.value.length);
    await userEvent.click(screen.getByRole('button', { name: 'Fjern merking' }));
    expect(lyrics).toHaveValue('Alle synger\nbare tenor');
  });

  it('marks a passage for someone by name, and empties the name', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: 'Kor\nTakk for i kveld' });
    renderAt('/songs/s1/lyrics/edit');
    const lyrics = (await screen.findByLabelText('Sangtekst')) as HTMLTextAreaElement;
    await waitFor(() => expect(lyrics).toHaveValue('Kor\nTakk for i kveld'));

    const apply = screen.getByRole('button', { name: 'Merk for navnet' });
    expect(apply).toBeDisabled();
    const name = screen.getByLabelText('Eller for noen andre, med navn');
    await userEvent.type(name, ' Per{x} ');
    lyrics.setSelectionRange(4, lyrics.value.length);
    await userEvent.click(apply);
    expect(lyrics).toHaveValue('Kor\n[Takk for i kveld]{@Perx}');
    expect(name).toHaveValue('');

    // A named passage can be marked again, for parts, and its tag goes away
    lyrics.setSelectionRange(0, lyrics.value.length);
    await userEvent.click(screen.getByRole('button', { name: 'Fjern merking' }));
    expect(lyrics).toHaveValue('Kor\nTakk for i kveld');
  });

  it('keeps the text box scrolled where it was', async () => {
    vi.mocked(api.getSongForEdit).mockResolvedValue({ ...mockSong, lyrics: 'en\nto\ntre' });
    renderAt('/songs/s1/lyrics/edit');
    const lyrics = (await screen.findByLabelText('Sangtekst')) as HTMLTextAreaElement;
    await waitFor(() => expect(lyrics).toHaveValue('en\nto\ntre'));

    await userEvent.click(screen.getByRole('checkbox', { name: '1. tenor' }));
    // Run the bar's next frame by hand, after the browser has scrolled the box
    const frames: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
    lyrics.setSelectionRange(3, 5);
    lyrics.scrollTop = 40;
    await userEvent.click(screen.getByRole('button', { name: 'Merk markert tekst' }));
    lyrics.scrollTop = 999; // what the browser does on a new value and selection
    frames.forEach((frame) => frame(0));
    raf.mockRestore();
    expect(lyrics.scrollTop).toBe(40);
    expect(lyrics.selectionStart).toBe(3);
    expect(lyrics.selectionEnd).toBe(3 + '[to]{T1}'.length);
  });

  it('asks for a selection first', async () => {
    renderAt('/songs/s1/lyrics/edit');
    await screen.findByLabelText('Sangtekst');
    await userEvent.click(screen.getByRole('button', { name: 'Fjern merking' }));
    expect(screen.getByText('Marker tekst i sangteksten først.')).toHaveAttribute('role', 'status');
  });
});

describe('guessKind', () => {
  it('guesses score for PDF files', () => {
    expect(guessKind('application/pdf')).toBe('score');
  });

  it('guesses audio for audio MIME types', () => {
    expect(guessKind('audio/mpeg')).toBe('audio');
  });

  it('guesses other for everything else', () => {
    expect(guessKind('image/png')).toBe('other');
  });
});

describe('FileUpload progress', () => {
  it('shows a progress bar with the file name while uploading', async () => {
    vi.mocked(files.uploadFile).mockImplementation(async ({ onProgress }) => {
      onProgress?.(0.5);
      return new Promise<SongFile>(() => {});
    });
    render(<FileUpload songId="s1" onUploaded={() => {}} />);

    await userEvent.upload(
      screen.getByLabelText('Velg filer'),
      new File(['x'], 'noter.pdf', { type: 'application/pdf' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Last opp' }));

    const bar = await screen.findByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('noter.pdf')).toBeInTheDocument();
    expect(files.uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ songId: 's1', kind: 'score' }),
    );
  });
});

describe('FileUpload kinds', () => {
  it('uploads a PDF as lyrics when Sangtekst is chosen', async () => {
    vi.mocked(files.uploadFile).mockImplementation(() => new Promise<SongFile>(() => {}));
    render(<FileUpload songId="s1" onUploaded={() => {}} />);

    await userEvent.upload(
      screen.getByLabelText('Velg filer'),
      new File(['x'], 'tekst.pdf', { type: 'application/pdf' }),
    );
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Sangtekst');
    await userEvent.click(screen.getByRole('button', { name: 'Last opp' }));

    await waitFor(() =>
      expect(files.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ songId: 's1', kind: 'lyrics' })),
    );
  });
});

describe('delete confirmations', () => {
  it('asks for confirmation before deleting a song', async () => {
    renderAt('/songs/s1/edit');
    await screen.findByLabelText('Tittel');

    await userEvent.click(screen.getByRole('button', { name: 'Slett sang' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Slette sangen?')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Avbryt' }));
    expect(api.deleteSong).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Slett sang' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Slett' }),
    );

    expect(api.deleteSong).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('Sangliste')).toBeInTheDocument();
  });

  it('asks for confirmation before deleting a file', async () => {
    vi.mocked(api.listSongFiles).mockResolvedValue([mockFile]);
    renderAt('/songs/s1/edit');
    await screen.findByText('noter');

    await userEvent.click(screen.getByRole('button', { name: 'Slett fil' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Slette filen?')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Avbryt' }));
    expect(files.deleteFile).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Slett fil' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Slett' }),
    );

    expect(files.deleteFile).toHaveBeenCalledWith('f1');
  });

  it('replaces a file with a new version of the same type and keeps it in the list', async () => {
    vi.mocked(api.listSongFiles).mockResolvedValue([mockFile]);
    vi.mocked(files.replaceFile).mockResolvedValue({ ...mockFile, filename: 'noter-v2.pdf', r2_key: 'new-key' });
    renderAt('/songs/s1/edit');
    await screen.findByText('noter');

    await userEvent.click(screen.getByRole('button', { name: 'Bytt ut noter' }));
    const picker = screen.getByLabelText<HTMLInputElement>('Bytt ut');
    expect(picker).toHaveAttribute('accept', 'application/pdf');
    const v2 = new File(['%PDF'], 'noter-v2.pdf', { type: 'application/pdf' });
    await userEvent.upload(picker, v2);

    expect(files.replaceFile).toHaveBeenCalledWith('f1', v2);
    expect(await screen.findByText('noter-v2')).toBeInTheDocument();
    expect(screen.queryByText('noter')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Notatene er beholdt');
  });

  it('shows an error when replacing fails', async () => {
    vi.mocked(api.listSongFiles).mockResolvedValue([mockFile]);
    vi.mocked(files.replaceFile).mockRejectedValue(new Error('415'));
    renderAt('/songs/s1/edit');
    await screen.findByText('noter');

    await userEvent.click(screen.getByRole('button', { name: 'Bytt ut noter' }));
    await userEvent.upload(screen.getByLabelText<HTMLInputElement>('Bytt ut'), new File(['%PDF'], 'x.pdf', { type: 'application/pdf' }));

    expect(await screen.findByText(/Kunne ikke bytte ut filen/)).toBeInTheDocument();
    expect(screen.getByText('noter')).toBeInTheDocument();
  });
});
