import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { PracticeListSummary, PracticeListDetail } from './api';
import { routes } from './routes';

const mocks = vi.hoisted(() => ({
  listPracticeLists: vi.fn(),
  fetchPracticeList: vi.fn(),
  editor: true,
}));

vi.mock('./api', () => ({
  listPracticeLists: mocks.listPracticeLists,
  fetchPracticeList: mocks.fetchPracticeList,
}));

vi.mock('../../lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/auth')>()),
  useAuth: () => ({ isEditor: mocks.editor, isActive: true, isAdmin: false, profile: null }),
}));

import PracticeListsPage from './PracticeListsPage';
import PracticeListPage from './PracticeListPage';

const summary1: PracticeListSummary = {
  id: 'pl1',
  name: 'Main rehearsal',
  archived: false,
  isCurrent: true,
  songCount: 3,
  setlists: [{ id: 'sl1', name: 'Christmas concert' }],
};

const summary2: PracticeListSummary = {
  id: 'pl2',
  name: 'Spring rehearsal',
  archived: true,
  isCurrent: false,
  songCount: 5,
  setlists: [],
};

const detail: PracticeListDetail = {
  id: 'pl1',
  name: 'Main rehearsal',
  notes: 'Bring sheet music',
  archived: false,
  isCurrent: true,
  songs: [
    { id: 's1', title: 'Song A', composer: 'Composer A', hasScore: true },
    { id: 's2', title: 'Song B', composer: null, hasScore: false },
    { id: 's3', title: 'Song C', composer: 'Composer C', hasScore: true },
  ],
  setlists: [
    { id: 'sl1', name: 'Christmas concert', archived: false },
    { id: 'sl2', name: 'Spring concert', archived: true },
  ],
};

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/practice-lists" element={<PracticeListsPage />} />
        <Route path="/practice-lists/:id" element={<PracticeListPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.editor = true;
  mocks.listPracticeLists.mockResolvedValue([summary1, summary2]);
  mocks.fetchPracticeList.mockResolvedValue(detail);
});

describe('PracticeListsPage', () => {
  it('shows the current list with the Gjeldende pill and the archive tab with its count', async () => {
    const user = userEvent.setup();
    renderAt('/practice-lists');

    expect(await screen.findByText('Main rehearsal')).toBeInTheDocument();
    expect(screen.getByText('Gjeldende')).toBeInTheDocument();
    expect(screen.getByText('3 sanger · Christmas concert')).toBeInTheDocument();
    expect(screen.queryByText('Spring rehearsal')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Arkiv (1)' }));

    expect(screen.getByText('Spring rehearsal')).toBeInTheDocument();
    expect(screen.getByText('5 sanger')).toBeInTheDocument();
  });

  it('shows the Ny øveliste link to editors', async () => {
    renderAt('/practice-lists');
    await screen.findByText('Main rehearsal');

    expect(screen.getByRole('link', { name: 'Ny øveliste' })).toBeInTheDocument();
  });

  it('hides the Ny øveliste link from members', async () => {
    mocks.editor = false;
    renderAt('/practice-lists');
    await screen.findByText('Main rehearsal');

    expect(screen.queryByRole('link', { name: 'Ny øveliste' })).not.toBeInTheDocument();
  });
});

describe('PracticeListPage', () => {
  it('lists songs in order with links to /songs/:id and concerts with links to /setlists/:id', async () => {
    renderAt('/practice-lists/pl1');
    expect(await screen.findByRole('heading', { name: 'Main rehearsal' })).toBeInTheDocument();

    const songLinks = screen.getAllByRole('link', { name: /Song [ABC]/ });
    expect(songLinks.map((link) => link.getAttribute('href'))).toEqual(['/songs/s1', '/songs/s2', '/songs/s3']);

    const songA = screen.getByRole('link', { name: /Song A/ });
    expect(within(songA).getByText('1')).toBeInTheDocument();
    expect(within(songA).getByText('Composer A')).toBeInTheDocument();

    const songB = screen.getByRole('link', { name: /Song B/ });
    expect(within(songB).getByText('2')).toBeInTheDocument();

    const songC = screen.getByRole('link', { name: /Song C/ });
    expect(within(songC).getByText('3')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Christmas concert' })).toHaveAttribute('href', '/setlists/sl1');
    expect(screen.getByRole('link', { name: 'Spring concert' })).toHaveAttribute('href', '/setlists/sl2');
  });

  it('shows the Noter pill only for songs with a score', async () => {
    renderAt('/practice-lists/pl1');
    expect(await screen.findByRole('heading', { name: 'Main rehearsal' })).toBeInTheDocument();

    expect(within(screen.getByRole('link', { name: /Song A/ })).getByText('Noter')).toBeInTheDocument();
    expect(within(screen.getByRole('link', { name: /Song B/ })).queryByText('Noter')).not.toBeInTheDocument();
  });

  it('shows the Rediger link to editors and hides it from members', async () => {
    const { unmount } = renderAt('/practice-lists/pl1');
    expect(await screen.findByRole('heading', { name: 'Main rehearsal' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rediger' })).toBeInTheDocument();
    unmount();

    mocks.editor = false;
    renderAt('/practice-lists/pl1');
    expect(await screen.findByRole('heading', { name: 'Main rehearsal' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Rediger' })).not.toBeInTheDocument();
  });
});

describe('practice list routes', () => {
  it('contains the edit routes', () => {
    const paths = routes.flatMap((r) => [r.path, ...(r.children?.map((c) => c.path) ?? [])].filter(Boolean) as string[]);
    expect(paths).toContain('/practice-lists/new');
    expect(paths).toContain('/practice-lists/:id/edit');
  });
});
