import { render, screen, waitFor } from '@testing-library/react';
import App from './App';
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

describe('App', () => {
  beforeEach(() => {
    authState.session = null;
    authState.user = null;
    authState.profile = null;
    authState.loading = false;
    authState.isActive = false;
    authState.isEditor = false;
    authState.isAdmin = false;
  });

  it('redirects logged out user to /login', async () => {
    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });
  });

  it('renders without throwing when loading is true', () => {
    authState.loading = true;
    const { container } = render(<App />);
    expect(container).toBeTruthy();
    expect(container.children.length).toBeGreaterThan(0);
  });
});
