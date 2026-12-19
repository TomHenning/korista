import { describe, it, expect, vi } from 'vitest';
import { render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import userEvent from '@testing-library/user-event';
import { renderMarkdown, voiceTagTokens } from './markdown';
import { useVoiceParts } from '../../lib/voiceParts';
import LyricsPage from './LyricsPage';
import { getLyrics } from './api';

const auth = vi.hoisted(() => ({ profile: null as { voice_part: string } | null, isEditor: false }));
vi.mock('../../lib/auth', () => ({ useAuth: () => auth }));

vi.mock('./api', () => ({
  getLyrics: vi.fn(async () => ({ id: 's1', title: 'Nidelven', lyrics: 'Vers en\nVers to' })),
}));

describe('markdown safety', () => {
  it('renders script tags as text, not as HTML', () => {
    const { container } = render(<div>{renderMarkdown('<script>alert(1)</script>')}</div>);
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });
});

describe('markdown structure', () => {
  it('renders headings, bold, and line breaks', () => {
    const { container } = render(<div>{renderMarkdown('# Vers\n**Kor** tekst\nlinje to')}</div>);
    expect(screen.getByRole('heading', { level: 1, name: 'Vers' })).toBeInTheDocument();
    expect(container.querySelector('strong')?.textContent).toBe('Kor');
    expect(container.querySelector('br')).not.toBeNull();
  });
});

describe('voice tags', () => {
  const voices = (highlight: string | null = null) => ({
    resolve: renderHook(() => useVoiceParts()).result.current.resolveTag,
    highlight,
  });

  it('colours a passage for one part and names the part for screen readers', () => {
    const { container } = render(<div>{renderMarkdown('Alle [bare tenor]{T1} igjen', voices())}</div>);
    const voice = container.querySelector('[data-voice]') as HTMLElement;
    expect(voice.dataset.voice).toBe('T1');
    expect(voice.style.getPropertyValue('--voice-color')).toBe('var(--voice-blue)');
    expect(voice).toHaveTextContent('1. tenor: bare tenor');
    expect(container).not.toHaveTextContent('{T1}');
  });

  it('expands a shorthand to the numbered parts and joins several parts', () => {
    const { container } = render(<div>{renderMarkdown('[a]{T} [b]{T1+B2}', voices())}</div>);
    const [tenors, mixed] = container.querySelectorAll<HTMLElement>('[data-voice]');
    expect(tenors.dataset.voice).toBe('T1 T2');
    expect(tenors).toHaveTextContent('1. tenor og 2. tenor: a');
    expect(mixed.dataset.voice).toBe('T1 B2');
    expect(mixed.style.getPropertyValue('--voice-second')).toBe('var(--voice-purple)');
    // Only a passage in more than one colour is underlined
    expect(mixed.className).toMatch(/mixed/);
    expect(tenors.className).not.toMatch(/mixed/);
  });

  it('shows unknown parts as plain text, without the tag', () => {
    const { container } = render(<div>{renderMarkdown('[ukjent]{X9} tekst', voices())}</div>);
    expect(container.querySelector('[data-voice]')).toBeNull();
    expect(container).toHaveTextContent(/^ukjent tekst$/);
  });

  it('keeps bold inside a tag', () => {
    const { container } = render(<div>{renderMarkdown('[**høyt**]{B1}', voices())}</div>);
    expect(container.querySelector('[data-voice] strong')).toHaveTextContent('høyt');
  });

  it('dims the passages that are not for the highlighted part', () => {
    const { container } = render(<div>{renderMarkdown('[a]{T1} [b]{T} [c]{B1}', voices('T1'))}</div>);
    const dimmed = Array.from(container.querySelectorAll('[data-voice]'), (el) => el.className.includes('dimmed'));
    expect(dimmed).toEqual([false, false, true]);
  });

  it('shows a passage for a name in italics, with the name once for lines in a row', () => {
    const { container } = render(
      <div>{renderMarkdown('[Takk]{@Per}\n[for i kveld]{@Per}\n[Alle]{T1}\n[Hei]{@publikum}', voices())}</div>,
    );
    const named = container.querySelectorAll<HTMLElement>('[data-name]');
    expect([...named].map((n) => n.dataset.name)).toEqual(['Per', 'Per', 'publikum']);
    expect(named[0]).toHaveTextContent('Per: Takk');
    expect(named[0].className).toMatch(/named/);
    // The second line for Per names him only for screen readers
    expect(named[1].firstElementChild?.className).toMatch(/srOnly/);
    expect(named[2].firstElementChild?.className).toMatch(/name/);
    expect(named[2].firstElementChild?.className).not.toMatch(/srOnly/);
    expect(container).not.toHaveTextContent('{@');
  });

  it('dims named passages when a part is highlighted', () => {
    const { container } = render(<div>{renderMarkdown('[Takk]{@Per}', voices('T1'))}</div>);
    expect((container.querySelector('[data-name]') as HTMLElement).className).toMatch(/dimmed/);
  });

  it('lists the codes of every voice tag, also inside bold or italic', () => {
    expect(voiceTagTokens('[a]{T1} **[b]{T+B2}** [c]{X9} plain')).toEqual([['T1'], ['T', 'B2'], ['X9']]);
  });
});

describe('LyricsPage', () => {
  it('highlights the member\'s own part when asked, and remembers it', async () => {
    vi.mocked(getLyrics).mockResolvedValue({ id: 's1', title: 'Nidelven', lyrics: '[Tenor]{T1} [Bass]{B1}' });
    auth.profile = { voice_part: 'T1' };
    const { container } = render(
      <MemoryRouter initialEntries={['/songs/s1/lyrics']}>
        <Routes>
          <Route path="/songs/:id/lyrics" element={<LyricsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const toggle = await screen.findByRole('button', { name: 'Fremhev min stemme' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('[data-voice="B1"]')?.className).toContain('dimmed');
    expect(container.querySelector('[data-voice="T1"]')?.className).not.toContain('dimmed');
    expect(localStorage.getItem('lyrics-highlight-voice')).toBe('on');
    auth.profile = null;
    localStorage.clear();
    vi.mocked(getLyrics).mockResolvedValue({ id: 's1', title: 'Nidelven', lyrics: 'Vers en\nVers to' });
  });

  it('shows the lyrics without any note tools', async () => {
    render(
      <MemoryRouter initialEntries={['/songs/s1/lyrics']}>
        <Routes>
          <Route path="/songs/:id/lyrics" element={<LyricsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Vers to')).toBeInTheDocument();
    expect(screen.queryByText(/notat/i)).not.toBeInTheDocument();
  });

  it('lists the voice parts used in the lyrics in the choir\'s order', async () => {
    vi.mocked(getLyrics).mockResolvedValue({
      id: 's1',
      title: 'Nidelven',
      lyrics: '[Alle tenorer]{T} [Bass]{B2} [Ukjent]{X9}',
    });
    render(
      <MemoryRouter initialEntries={['/songs/s1/lyrics']}>
        <Routes>
          <Route path="/songs/:id/lyrics" element={<LyricsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const legend = await screen.findByRole('list', { name: 'Stemmer i teksten' });
    const items = within(legend)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual(['1. tenor', '2. tenor', '2. bass']);
    vi.mocked(getLyrics).mockResolvedValue({ id: 's1', title: 'Nidelven', lyrics: 'Vers en\nVers to' });
  });

  it('offers editors a way to edit the lyrics', async () => {
    const page = () =>
      render(
        <MemoryRouter initialEntries={['/songs/s1/lyrics']}>
          <Routes>
            <Route path="/songs/:id/lyrics" element={<LyricsPage />} />
          </Routes>
        </MemoryRouter>,
      );
    const { unmount } = page();
    expect(await screen.findByText('Vers to')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Rediger' })).toBeNull();
    unmount();

    auth.isEditor = true;
    page();
    expect(await screen.findByRole('link', { name: 'Rediger' })).toHaveAttribute('href', '/songs/s1/lyrics/edit');
    auth.isEditor = false;
  });

  it('shows no legend when the lyrics have no voice tags', async () => {
    render(
      <MemoryRouter initialEntries={['/songs/s1/lyrics']}>
        <Routes>
          <Route path="/songs/:id/lyrics" element={<LyricsPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Vers to')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Stemmer i teksten' })).toBeNull();
  });
});
