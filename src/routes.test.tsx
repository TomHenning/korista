import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { buildRoutes } from './routes';
import { vi, describe, it, beforeEach, expect } from 'vitest';

const authState = vi.hoisted(() => ({
  session: null,
  user: null,
  profile: null,
  loading: false,
  isActive: false,
  isEditor: false,
  isAdmin: false,
  signInWithProvider: vi.fn(),
  signInWithEmail: vi.fn(),
  signOut: vi.fn(),
  refreshProfile: vi.fn(),
}));

vi.mock('./lib/auth', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => authState,
}));

// The admin pages load data on mount; give them an empty member list.
vi.mock('./features/admin/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./features/admin/api')>()),
  listMembers: vi.fn().mockResolvedValue([]),
}));

// The app shell counts unread messages over a realtime channel; keep it offline.
vi.mock('./features/messages/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./features/messages/api')>()),
  unreadCounts: vi.fn().mockResolvedValue({}),
  subscribeToAllMessages: vi.fn(() => () => {}),
}));

describe('router guards', () => {
  let router: ReturnType<typeof createMemoryRouter>;

  beforeEach(() => {
    authState.session = null;
    authState.user = null;
    authState.profile = null;
    authState.loading = false;
    authState.isActive = false;
    authState.isEditor = false;
    authState.isAdmin = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/songs'] });
  });

  it('redirects logged out user to /login', async () => {
    authState.session = null;
    authState.loading = false;

    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    // The real login page, not a placeholder (it once showed "Kommer snart").
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(/kommer snart|coming soon/i)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('shows the join page to a pending user, not a placeholder', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = { id: '1', status: 'pending', role: 'member' } as any;
    authState.loading = false;
    authState.isActive = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/join'] });
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByText(/kommer snart|coming soon/i)).not.toBeInTheDocument();
  });

  it('redirects pending user to /join', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = { id: '1', status: 'pending', role: 'member' } as any;
    authState.loading = false;
    authState.isActive = false;
    authState.isEditor = false;
    authState.isAdmin = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/songs'] });
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/join');
    });
  });

  it('allows active member to access /songs', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = { id: '1', status: 'active', role: 'member' } as any;
    authState.loading = false;
    authState.isActive = true;
    authState.isEditor = false;
    authState.isAdmin = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/songs'] });
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/songs');
    });
  });

  it('shows no access for member on /admin/members', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = { id: '1', status: 'active', role: 'member' } as any;
    authState.loading = false;
    authState.isActive = true;
    authState.isEditor = false;
    authState.isAdmin = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/admin/members'] });
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/members');
    });
    // The page shows "Ingen tilgang" in both the title and the EmptyState
    // Lazy routes render after their module loads, so wait for the text.
    const elements = await screen.findAllByText('Ingen tilgang');
    expect(elements.length).toBeGreaterThanOrEqual(1);
  });

  it('allows admin to access /admin/members', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = { id: '1', status: 'active', role: 'admin' } as any;
    authState.loading = false;
    authState.isActive = true;
    authState.isEditor = true;
    authState.isAdmin = true;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/admin/members'] });
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/members');
    });
    // Admin should not see the "Ingen tilgang" message
    const elements = screen.queryAllByText('Ingen tilgang');
    expect(elements.length).toBe(0);
    // The guard is a layout route: the members page itself must render
    // (it once rendered nothing because the guard had no <Outlet />).
    expect(await screen.findByRole('heading', { level: 1, name: /medlemmer|members/i })).toBeInTheDocument();
  });

  it('does not let a logged-in user without a loaded profile into the app', async () => {
    authState.session = { user: { id: '1' } } as any;
    authState.user = { id: '1' } as any;
    authState.profile = null;
    authState.loading = false;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/songs'] });
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/songs');
    expect(screen.queryByText('Kommer snart')).not.toBeInTheDocument();
  });

  it('shows spinner while loading and does not redirect', async () => {
    authState.session = null;
    authState.loading = true;

    router = createMemoryRouter(buildRoutes(), { initialEntries: ['/songs'] });
    render(<RouterProvider router={router} />);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/songs');
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
