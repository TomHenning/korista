import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import type { Session, User } from '@supabase/supabase-js';
import type { Profile } from '../types/db';
import { AuthProvider, useAuth, LOGIN_PROVIDERS, type AuthContextValue } from './auth';

const hoisted = vi.hoisted(() => {
  const getSession = vi.fn();
  const onAuthStateChange = vi.fn();
  const signInWithOAuth = vi.fn();
  const signInWithOtp = vi.fn();
  const signOut = vi.fn();
  const maybeSingle = vi.fn();
  const from = vi.fn();
  const fake = {
    auth: { getSession, onAuthStateChange, signInWithOAuth, signInWithOtp, signOut },
    from,
  };
  return { fake, getSession, onAuthStateChange, signInWithOAuth, signInWithOtp, signOut, maybeSingle, from };
});

vi.mock('./clearUserData', () => ({ clearUserData: vi.fn(async () => undefined) }));
import { clearUserData } from './clearUserData';

vi.mock('./supabase', () => ({
  getSupabase: () => hoisted.fake,
}));

const { getSession, onAuthStateChange, signInWithOAuth, signInWithOtp, signOut, maybeSingle, from } =
  hoisted;

function resetFake() {
  for (const fn of [
    getSession,
    onAuthStateChange,
    signInWithOAuth,
    signInWithOtp,
    signOut,
    maybeSingle,
    from,
  ]) {
    fn.mockReset();
  }

  getSession.mockResolvedValue({ data: { session: null }, error: null });
  onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  signInWithOAuth.mockResolvedValue({ error: null });
  signInWithOtp.mockResolvedValue({ error: null });
  signOut.mockResolvedValue({ error: null });
  maybeSingle.mockResolvedValue({ data: null, error: null });
  from.mockImplementation(() => ({
    select: () => ({
      eq: () => ({
        maybeSingle,
      }),
    }),
  }));
}

function createMockSession(userId: string, email: string): Session {
  return {
    access_token: 'token',
    user: {
      id: userId,
      email,
      user_metadata: {},
    } as User,
  } as unknown as Session;
}

function createMockProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: 'user-1',
    full_name: 'Test User',
    email: 'test@example.com',
    phone: null,
    voice_part: null,
    role: 'member',
    status: 'active',
    locale: 'nb',
    approval_requested_at: null,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function text(testId: string): string | null {
  return screen.getByTestId(testId).textContent;
}

function TestComponent() {
  const { session, user, profile, loading, isActive, isEditor, isAdmin, signOut: doSignOut } =
    useAuth();

  return (
    <div>
      <div data-testid="loading">{loading ? 'true' : 'false'}</div>
      <div data-testid="session">{session ? 'has-session' : 'no-session'}</div>
      <div data-testid="user">{user ? user.id : 'no-user'}</div>
      <div data-testid="profile-status">{profile?.status ?? 'no-profile'}</div>
      <div data-testid="is-active">{isActive ? 'true' : 'false'}</div>
      <div data-testid="is-editor">{isEditor ? 'true' : 'false'}</div>
      <div data-testid="is-admin">{isAdmin ? 'true' : 'false'}</div>
      <button data-testid="signout-btn" onClick={() => void doSignOut()}>
        Sign out
      </button>
    </div>
  );
}

function renderWithAuth() {
  return render(
    <AuthProvider>
      <TestComponent />
    </AuthProvider>
  );
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('AuthProvider', () => {
  beforeEach(() => {
    resetFake();
  });

  describe('loading state', () => {
    it('starts with loading true, then loading is false after session and profile load', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({ data: createMockProfile(), error: null });

      renderWithAuth();

      expect(text('loading')).toBe('true');

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('profile-status')).toBe('active');
    });

    it('loading stays true while the profile query is pending, even after getSession resolved', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      const profile = createMockProfile();

      let resolveProfile!: (value: { data: Profile | null; error: null }) => void;
      const pendingProfile = new Promise<{ data: Profile | null; error: null }>((resolve) => {
        resolveProfile = resolve;
      });

      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockReturnValueOnce(pendingProfile);

      renderWithAuth();

      await waitFor(() => {
        expect(maybeSingle).toHaveBeenCalled();
      });
      await act(async () => {
        await flushMicrotasks();
        await flushMicrotasks();
      });

      expect(text('loading')).toBe('true');
      expect(text('profile-status')).toBe('no-profile');

      await act(async () => {
        resolveProfile({ data: profile, error: null });
        await flushMicrotasks();
      });

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('profile-status')).toBe('active');
    });
  });

  describe('role flags', () => {
    it('active member: isActive true, isEditor false, isAdmin false', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({
        data: createMockProfile({ status: 'active', role: 'member' }),
        error: null,
      });

      renderWithAuth();

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('is-active')).toBe('true');
      expect(text('is-editor')).toBe('false');
      expect(text('is-admin')).toBe('false');
    });

    it('active editor: isEditor true, isAdmin false', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({
        data: createMockProfile({ status: 'active', role: 'editor' }),
        error: null,
      });

      renderWithAuth();

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('is-editor')).toBe('true');
      expect(text('is-admin')).toBe('false');
    });

    it('active admin: isEditor true, isAdmin true', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({
        data: createMockProfile({ status: 'active', role: 'admin' }),
        error: null,
      });

      renderWithAuth();

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('is-editor')).toBe('true');
      expect(text('is-admin')).toBe('true');
    });

    it('pending user with role admin: all flags false', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({
        data: createMockProfile({ status: 'pending', role: 'admin' }),
        error: null,
      });

      renderWithAuth();

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('is-active')).toBe('false');
      expect(text('is-editor')).toBe('false');
      expect(text('is-admin')).toBe('false');
    });
  });

  describe('no session', () => {
    it('loading false, user null, profile null, all flags false, profile query not called', async () => {
      renderWithAuth();

      await waitFor(() => {
        expect(text('loading')).toBe('false');
      });
      expect(text('session')).toBe('no-session');
      expect(text('user')).toBe('no-user');
      expect(text('profile-status')).toBe('no-profile');
      expect(text('is-active')).toBe('false');
      expect(text('is-editor')).toBe('false');
      expect(text('is-admin')).toBe('false');
      expect(from).not.toHaveBeenCalled();
    });
  });

  describe('signOut', () => {
    it('clears session, user and profile', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({ data: createMockProfile(), error: null });

      renderWithAuth();

      await waitFor(() => {
        expect(text('session')).toBe('has-session');
      });

      fireEvent.click(screen.getByTestId('signout-btn'));

      await waitFor(() => {
        expect(text('session')).toBe('no-session');
      });
      expect(signOut).toHaveBeenCalledTimes(1);
      expect(clearUserData).toHaveBeenCalledTimes(1);
      expect(text('user')).toBe('no-user');
      expect(text('profile-status')).toBe('no-profile');
    });

    it('signs out this device and clears its data when the server cannot be reached', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({ data: createMockProfile(), error: null });
      signOut.mockResolvedValueOnce({ error: new Error('Failed to fetch') });

      renderWithAuth();

      await waitFor(() => {
        expect(text('session')).toBe('has-session');
      });

      fireEvent.click(screen.getByTestId('signout-btn'));

      await waitFor(() => {
        expect(text('session')).toBe('no-session');
      });
      expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' });
      expect(clearUserData).toHaveBeenCalledTimes(1);
      expect(text('profile-status')).toBe('no-profile');
    });
  });

  describe('view as a lower role', () => {
    function ViewAsProbe() {
      const { isEditor, isAdmin, realRole, viewRole, setViewRole, signOut: doSignOut } = useAuth();
      return (
        <div>
          <div data-testid="flags">{`${isEditor}/${isAdmin}/${realRole}/${viewRole}`}</div>
          <button onClick={() => setViewRole('member')}>as member</button>
          <button onClick={() => setViewRole('editor')}>as editor</button>
          <button onClick={() => setViewRole('admin')}>as admin</button>
          <button onClick={() => void doSignOut()}>out</button>
        </div>
      );
    }

    async function renderAs(role: Profile['role']) {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({ data: createMockProfile({ status: 'active', role }), error: null });
      render(
        <AuthProvider>
          <ViewAsProbe />
        </AuthProvider>
      );
      await waitFor(() => expect(text('flags')).not.toContain('null'));
    }

    beforeEach(() => sessionStorage.clear());

    it('starts at the real (highest) role', async () => {
      await renderAs('admin');
      expect(text('flags')).toBe('true/true/admin/admin');
    });

    it('lowers the rights the interface acts on, and goes back', async () => {
      await renderAs('admin');
      fireEvent.click(screen.getByText('as member'));
      expect(text('flags')).toBe('false/false/admin/member');
      expect(sessionStorage.getItem('korista-view-as')).toBe('member');
      fireEvent.click(screen.getByText('as editor'));
      expect(text('flags')).toBe('true/false/admin/editor');
      fireEvent.click(screen.getByText('as admin'));
      expect(text('flags')).toBe('true/true/admin/admin');
      expect(sessionStorage.getItem('korista-view-as')).toBeNull();
    });

    it('can never raise the rights', async () => {
      await renderAs('editor');
      fireEvent.click(screen.getByText('as admin'));
      expect(text('flags')).toBe('true/false/editor/editor');
    });

    it('is forgotten on sign-out', async () => {
      await renderAs('admin');
      fireEvent.click(screen.getByText('as member'));
      fireEvent.click(screen.getByText('out'));
      await waitFor(() => expect(sessionStorage.getItem('korista-view-as')).toBeNull());
    });
  });

  describe('LOGIN_PROVIDERS', () => {
    it('contains google and azure entries with the Microsoft label for azure', () => {
      const googleEntry = LOGIN_PROVIDERS.find((p) => p.id === 'google');
      const azureEntry = LOGIN_PROVIDERS.find((p) => p.id === 'azure');

      expect(googleEntry).toBeDefined();
      expect(googleEntry?.label).toBe('Google');
      expect(azureEntry).toBeDefined();
      expect(azureEntry?.label).toBe('Microsoft');
    });
  });

  describe('signInWithProvider', () => {
    it('calls auth.signInWithOAuth with provider azure and the Microsoft scopes', async () => {
      const session = createMockSession('user-1', 'test@example.com');
      getSession.mockResolvedValueOnce({ data: { session }, error: null });
      maybeSingle.mockResolvedValueOnce({ data: createMockProfile(), error: null });

      let captured: AuthContextValue | null = null;

      function CaptureComponent() {
        captured = useAuth();
        return null;
      }

      render(
        <AuthProvider>
          <CaptureComponent />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(captured).not.toBeNull();
      });

      await captured!.signInWithProvider('azure');

      expect(signInWithOAuth).toHaveBeenCalledWith({
        provider: 'azure',
        options: {
          redirectTo: window.location.origin,
          scopes: 'email openid profile',
        },
      });
    });
  });
});
