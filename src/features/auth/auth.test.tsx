import { describe, it, beforeEach, afterEach, vi, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import type { ReactElement } from 'react';
import LoginPage from './LoginPage';
import JoinPage from './JoinPage';
import { useAuth, type AuthContextValue } from '../../lib/auth';
import * as api from './api';

vi.mock('../../lib/auth', () => ({
  useAuth: vi.fn(),
}));

const demo = vi.hoisted(() => ({ password: null as string | null, siteKey: null as string | null }));
vi.mock('../../config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config')>()),
  get DEMO_PASSWORD() {
    return demo.password;
  },
  get TURNSTILE_SITE_KEY() {
    return demo.siteKey;
  },
}));

// Stands in for Cloudflare's widget: a button that passes the check.
vi.mock('./Turnstile', async () => {
  const { createElement } = await import('react');
  return {
    Turnstile: ({ onToken }: { onToken: (token: string | null) => void }) =>
      createElement('button', { type: 'button', onClick: () => onToken('captcha-token') }, 'Pass the check'),
  };
});

vi.mock('./api', () => ({
  LOGIN_PROVIDERS: [
    { id: 'google', labelKey: 'providers.google' },
    { id: 'azure', labelKey: 'providers.azure' },
  ],
  signInWithProvider: vi.fn(),
  signInWithMagicLink: vi.fn(),
  signInToDemo: vi.fn(),
  joinWithCode: vi.fn(),
  requestApproval: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockSignInWithProvider = vi.mocked(api.signInWithProvider);
const mockSignInWithMagicLink = vi.mocked(api.signInWithMagicLink);
const mockJoinWithCode = vi.mocked(api.joinWithCode);
const mockRequestApproval = vi.mocked(api.requestApproval);

function authState(overrides: Record<string, unknown> = {}): AuthContextValue {
  return {
    session: { user: { email: 'kari@example.no' } },
    user: null,
    profile: { status: 'pending', email: 'kari@example.no', approval_requested_at: null },
    loading: false,
    isActive: false,
    isEditor: false,
    isAdmin: false,
    signInWithProvider: vi.fn(),
    signInWithEmail: vi.fn(),
    signOut: vi.fn(),
    refreshProfile: vi.fn(),
    ...overrides,
  } as unknown as AuthContextValue;
}

function renderAt(path: string): ReturnType<typeof render> {
  const app: ReactElement = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<div>HJEM</div>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/join" element={<JoinPage />} />
      </Routes>
    </MemoryRouter>
  );
  return render(app);
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Signed out, so the page does not redirect away from /login.
    mockedUseAuth.mockReturnValue(authState({ session: null, profile: null }));
  });

  it('renders a button for each provider with Norwegian labels', () => {
    renderAt('/login');
    expect(screen.getByRole('button', { name: 'Logg inn med Google' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Logg inn med Microsoft' })).toBeInTheDocument();
  });

  it('switches to English and back before signing in, and remembers the choice', async () => {
    const user = userEvent.setup();
    renderAt('/login');
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByRole('button', { name: 'Log in with Google' })).toBeInTheDocument();
    expect(localStorage.getItem('lang')).toBe('en');
    expect(document.documentElement.lang).toBe('en');

    await user.click(screen.getByRole('button', { name: 'Norsk' }));
    expect(await screen.findByRole('button', { name: 'Logg inn med Google' })).toBeInTheDocument();
    expect(localStorage.getItem('lang')).toBe('nb');
  });

  it('shows each provider\'s logo, hidden from screen readers', () => {
    renderAt('/login');
    for (const [name, id] of [['Logg inn med Google', 'google'], ['Logg inn med Microsoft', 'azure']]) {
      const icon = screen.getByRole('button', { name }).querySelector(`svg[data-provider-icon="${id}"]`);
      expect(icon).not.toBeNull();
      expect(icon).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('calls signInWithProvider("google") when clicking Google', async () => {
    const user = userEvent.setup();
    mockSignInWithProvider.mockResolvedValue(undefined);
    renderAt('/login');

    await user.click(screen.getByRole('button', { name: 'Logg inn med Google' }));

    expect(mockSignInWithProvider).toHaveBeenCalledTimes(1);
    expect(mockSignInWithProvider).toHaveBeenCalledWith('google');
  });

  it('sends a magic link and shows the confirmation with the address', async () => {
    const user = userEvent.setup();
    mockSignInWithMagicLink.mockResolvedValue(undefined);
    renderAt('/login');

    await user.type(screen.getByLabelText('E-postadresse'), 'test@example.com');
    await user.click(screen.getByRole('button', { name: 'Send innloggingslenke' }));

    expect(mockSignInWithMagicLink).toHaveBeenCalledTimes(1);
    expect(mockSignInWithMagicLink).toHaveBeenCalledWith('test@example.com');

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Sjekk e-posten din.');
    expect(status).toHaveTextContent('test@example.com');
  });

  it('shows an error and does not send when the email is empty', async () => {
    renderAt('/login');

    // fireEvent.submit bypasses native constraint validation (the field is required).
    const form = screen.getByRole('button', { name: 'Send innloggingslenke' }).closest('form');
    fireEvent.submit(form as HTMLFormElement);

    expect(await screen.findByText('Skriv inn e-postadressen din.')).toBeInTheDocument();
    expect(mockSignInWithMagicLink).not.toHaveBeenCalled();
  });

  it('shows an error when the magic link request fails', async () => {
    const user = userEvent.setup();
    mockSignInWithMagicLink.mockRejectedValue(new Error('failed'));
    renderAt('/login');

    await user.type(screen.getByLabelText('E-postadresse'), 'test@example.com');
    await user.click(screen.getByRole('button', { name: 'Send innloggingslenke' }));

    expect(await screen.findByText('Innlogging mislyktes. Prøv igjen.')).toBeInTheDocument();
  });
});

describe('LoginPage in the demo', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    demo.password = 'demo';
    mockedUseAuth.mockReturnValue(authState({ session: null, profile: null }));
  });

  afterEach(() => {
    demo.password = null;
    demo.siteKey = null;
  });

  it('offers only the demo accounts, no real sign-in', () => {
    renderAt('/login');
    expect(screen.getByRole('button', { name: 'Prøv som medlem' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prøv som redaktør' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prøv som administrator' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Logg inn med Google' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('E-postadresse')).not.toBeInTheDocument();
    expect(screen.getByText(/nullstilles hver hele time/)).toBeInTheDocument();
  });

  it('signs in with the chosen account, and says so when it fails', async () => {
    const user = userEvent.setup();
    vi.mocked(api.signInToDemo).mockRejectedValueOnce(new Error('down'));
    renderAt('/login');
    await user.click(screen.getByRole('button', { name: 'Prøv som redaktør' }));
    expect(api.signInToDemo).toHaveBeenCalledWith('editor@example.org', null);
    expect(await screen.findByText('Innlogging mislyktes. Prøv igjen.')).toBeInTheDocument();
  });

  it('with Turnstile, waits for the check and signs in with its token', async () => {
    const user = userEvent.setup();
    demo.siteKey = 'site-key';
    renderAt('/login');
    expect(screen.getByRole('button', { name: 'Prøv som medlem' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Pass the check' }));
    await user.click(screen.getByRole('button', { name: 'Prøv som medlem' }));
    expect(api.signInToDemo).toHaveBeenCalledWith('member@example.org', 'captcha-token');
  });

  it('with Turnstile, asks for a new check after a failed sign-in', async () => {
    const user = userEvent.setup();
    demo.siteKey = 'site-key';
    vi.mocked(api.signInToDemo).mockRejectedValueOnce(new Error('captcha failed'));
    renderAt('/login');
    await user.click(screen.getByRole('button', { name: 'Pass the check' }));
    await user.click(screen.getByRole('button', { name: 'Prøv som medlem' }));

    expect(await screen.findByText('Innlogging mislyktes. Prøv igjen.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prøv som medlem' })).toBeDisabled();
  });
});

describe('JoinPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.removeItem('korista-invite-code');
    mockedUseAuth.mockReturnValue(authState());
  });

  it('sends a signed-out visitor with an invite link to login, keeping the code', async () => {
    mockedUseAuth.mockReturnValue(authState({ session: null, profile: null }));
    renderAt('/join?code=abc23xyz');

    // The login page, telling them they are invited (it once hung on "Loading profile...")
    expect(await screen.findByText(/Du er invitert/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Logg inn med Google' })).toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).not.toBeInTheDocument();
    expect(localStorage.getItem('korista-invite-code')).toBe('ABC23XYZ');
  });

  it('fills in the remembered code after signing in and forgets it once used', async () => {
    const user = userEvent.setup();
    localStorage.setItem('korista-invite-code', 'ABC23XYZ');
    mockJoinWithCode.mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(authState({ refreshProfile: vi.fn().mockResolvedValue(undefined) }));
    renderAt('/join');

    expect(screen.getByLabelText('Invitasjonskode')).toHaveValue('ABC23XYZ');
    expect(screen.getByText('Koden fra invitasjonen er fylt inn.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bruk kode' }));

    expect(mockJoinWithCode).toHaveBeenCalledWith('ABC23XYZ');
    expect(await screen.findByText('HJEM')).toBeInTheDocument();
    expect(localStorage.getItem('korista-invite-code')).toBeNull();
  });

  it('offers retry instead of waiting forever when the profile is missing', async () => {
    const user = userEvent.setup();
    const refreshProfile = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(authState({ profile: null, refreshProfile }));
    renderAt('/join');

    expect(screen.getByText('Fant ikke profilen din.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Prøv igjen' }));
    expect(refreshProfile).toHaveBeenCalledTimes(1);
  });

  it('joins with a valid code (normalised) and navigates to home', async () => {
    const user = userEvent.setup();
    mockJoinWithCode.mockResolvedValue(undefined);
    const refreshProfile = vi.fn().mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue(authState({ refreshProfile }));
    renderAt('/join');

    await user.type(screen.getByLabelText('Invitasjonskode'), ' abc23xyz ');
    await user.click(screen.getByRole('button', { name: 'Bruk kode' }));

    await waitFor(() => expect(refreshProfile).toHaveBeenCalledTimes(1));
    expect(mockJoinWithCode).toHaveBeenCalledWith('ABC23XYZ');
    expect(await screen.findByText('HJEM')).toBeInTheDocument();
  });

  it('shows an error for an invalid code and does not navigate', async () => {
    const user = userEvent.setup();
    mockJoinWithCode.mockRejectedValue(new Error('invalid_code'));
    renderAt('/join');

    await user.type(screen.getByLabelText('Invitasjonskode'), 'invalid');
    await user.click(screen.getByRole('button', { name: 'Bruk kode' }));

    // The message appears in the field error and in the ErrorMessage box.
    const messages = await screen.findAllByText('Koden er ugyldig eller utløpt.');
    expect(messages.length).toBeGreaterThan(0);
    expect(screen.queryByText('HJEM')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Invitasjonskode')).toBeInTheDocument();
  });

  it('requests approval and shows the waiting state', async () => {
    const user = userEvent.setup();
    mockRequestApproval.mockResolvedValue(undefined);
    renderAt('/join');

    await user.click(screen.getByRole('button', { name: 'Be om godkjenning' }));

    expect(mockRequestApproval).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Venter på godkjenning')).toBeInTheDocument();
    expect(screen.queryByLabelText('Invitasjonskode')).not.toBeInTheDocument();
  });

  it('shows the waiting state on first render when approval_requested_at is set', () => {
    mockedUseAuth.mockReturnValue(
      authState({
        profile: {
          status: 'pending',
          email: 'kari@example.no',
          approval_requested_at: new Date().toISOString(),
        },
      })
    );
    renderAt('/join');

    expect(screen.getByText('Venter på godkjenning')).toBeInTheDocument();
    expect(screen.queryByLabelText('Invitasjonskode')).not.toBeInTheDocument();
  });
});
