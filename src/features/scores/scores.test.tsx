import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import ScorePage from './ScorePage';
import * as songsApi from '../songs/api';
import type { SongDetail } from '../songs/api';
import { getFileLink } from '../../lib/files';

// Shared pdf.js mocks (hoisted so the vi.mock factories can use them)
const pdf = vi.hoisted(() => {
  const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const getPage = vi.fn(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render,
  }));
  const destroy = vi.fn(async () => undefined);
  const doc = { numPages: 3, getPage };
  // pdf.js 6: the loading task (not the document) is destroyed.
  const getDocument = vi.fn((_src?: unknown) => ({ promise: Promise.resolve(doc), destroy }));
  return { doc, getDocument };
});

vi.mock('pdfjs-dist', () => ({
  getDocument: pdf.getDocument,
  GlobalWorkerOptions: { workerSrc: '' },
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'worker.js' }));

vi.mock('../songs/api', () => ({
  getSong: vi.fn(),
}));

vi.mock('../../lib/files', () => ({
  getFileLink: vi.fn(),
}));

// Shows the current query string so tests can check ?page=
function SearchReader() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderViewer(path = '/songs/song-1/scores/file-1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/songs/:id/scores/:fileId"
          element={
            <>
              <ScorePage />
              <SearchReader />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
}

const originalGetContext = HTMLCanvasElement.prototype.getContext;

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('ScorePage', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    // No 2D context in jsdom: PdfCanvas skips drawing
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof originalGetContext;
  });

  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.mocked(songsApi.getSong).mockResolvedValue({
      song: { id: 'song-1', title: 'Ave verum', status: 'active', updated_at: '' },
      files: [],
    } as unknown as SongDetail);
    vi.mocked(getFileLink).mockResolvedValue('https://files.example/f/1?sig=x');
  });

  it('shows the loaded page text "Side 1 av 3"', async () => {
    renderViewer();
    expect(await screen.findByText('Side 1 av 3')).toBeInTheDocument();
  });

  it('?page=2 in the URL shows "Side 2 av 3"', async () => {
    renderViewer('/songs/song-1/scores/file-1?page=2');
    expect(await screen.findByText('Side 2 av 3')).toBeInTheDocument();
  });

  it('next button moves to page 2 and the URL contains page=2; previous is disabled on page 1', async () => {
    renderViewer();
    await screen.findByText('Side 1 av 3');

    expect(screen.getByRole('button', { name: 'Forrige side' })).toBeDisabled();
    const nextBtn = screen.getByRole('button', { name: 'Neste side' });
    expect(nextBtn).toBeEnabled();

    fireEvent.click(nextBtn);

    expect(await screen.findByText('Side 2 av 3')).toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('page=2');
  });

  it('next is disabled on page 3; previous enabled', async () => {
    renderViewer('/songs/song-1/scores/file-1?page=3');
    await screen.findByText('Side 3 av 3');

    expect(screen.getByRole('button', { name: 'Neste side' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Forrige side' })).toBeEnabled();
  });

  it('zoom buttons are present, zoom out is enabled and all zoom buttons can be clicked', async () => {
    renderViewer();
    await screen.findByText('Side 1 av 3');

    const zoomOutBtn = screen.getByRole('button', { name: 'Zoom ut' });
    const zoomInBtn = screen.getByRole('button', { name: 'Zoom inn' });
    const fitWidthBtn = screen.getByRole('button', { name: 'Tilpass bredde' });

    expect(zoomOutBtn).toBeEnabled();
    fireEvent.click(zoomOutBtn);
    fireEvent.click(zoomInBtn);
    fireEvent.click(fitWidthBtn);

    expect(screen.getByText('Side 1 av 3')).toBeInTheDocument();
  });

  it('shows the error text and retry button, then loads after retry', async () => {
    pdf.getDocument.mockImplementationOnce(() => ({ promise: Promise.reject(new Error('boom')), destroy: vi.fn(async () => undefined) }));

    renderViewer();

    expect(await screen.findByText('Noten kunne ikke åpnes.')).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: 'Prøv igjen' });

    fireEvent.click(retryBtn);

    expect(await screen.findByText('Side 1 av 3')).toBeInTheDocument();
  });

  it('a horizontal swipe turns the page, but not when zoomed in or with two fingers', async () => {
    renderViewer();
    await screen.findByText('Side 1 av 3');
    const main = screen.getByRole('main');

    fireEvent.pointerDown(main, { clientX: 300, isPrimary: true });
    fireEvent.pointerUp(main, { clientX: 200, isPrimary: true });
    expect(screen.getByText('Side 2 av 3')).toBeInTheDocument();

    fireEvent.pointerDown(main, { clientX: 300, isPrimary: true });
    fireEvent.pointerDown(main, { clientX: 320, isPrimary: false });
    fireEvent.pointerUp(main, { clientX: 200, isPrimary: true });
    expect(screen.getByText('Side 2 av 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zoom inn' }));
    fireEvent.pointerDown(main, { clientX: 300, isPrimary: true });
    fireEvent.pointerUp(main, { clientX: 200, isPrimary: true });
    expect(screen.getByText('Side 2 av 3')).toBeInTheDocument();
  });

  it('ArrowRight key on window moves to page 2', async () => {
    renderViewer();
    await screen.findByText('Side 1 av 3');

    // The key listener that knows the page count is attached in an effect that can run just
    // after the text appears (slow CI machines). Press again until it has been attached;
    // pressing twice before the re-render is harmless (both go to page 2).
    await waitFor(() => {
      if (!screen.queryByText('Side 2 av 3')) {
        fireEvent.keyDown(window, { key: 'ArrowRight' });
        throw new Error('page 2 not shown yet');
      }
    });
    expect(screen.getByText('Side 2 av 3')).toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('page=2');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('the invert button starts unpressed, then inverts the page and saves the choice', async () => {
    const { container } = renderViewer();
    await screen.findByText('Side 1 av 3');
    const invertBtn = screen.getByRole('button', { name: 'Inverter farger' });
    const wrapper = container.querySelector('canvas')?.parentElement;
    expect(invertBtn).toHaveAttribute('aria-pressed', 'false');
    expect(wrapper?.className).not.toContain('inverted');

    fireEvent.click(invertBtn);

    expect(invertBtn).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('canvas')?.parentElement?.className).toContain('inverted');
    expect(localStorage.getItem('score-invert')).toBe('on');
  });

  it('starts inverted when the saved choice is on', async () => {
    localStorage.setItem('score-invert', 'on');
    renderViewer();
    await screen.findByText('Side 1 av 3');
    expect(screen.getByRole('button', { name: 'Inverter farger' })).toHaveAttribute('aria-pressed', 'true');
  });
});
