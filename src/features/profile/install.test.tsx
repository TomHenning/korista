import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { listenForInstallPrompt } from '../../lib/install';
import InstallPage from './InstallPage';
import MorePage from './MorePage';

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ isAdmin: false, signOut: vi.fn() }),
}));

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';

const INSTALL_BUTTON = 'Legg til på hjem-skjermen';
const INSTALLED_TEXT =
  'Korista er lagt til på hjem-skjermen din. Åpne den derfra, så får du varsler og fullskjerm.';
const INTRO_TEXT =
  'Legg Korista på hjem-skjermen, så åpner den seg som en vanlig app, virker uten nett og kan gi deg varsler.';
const IOS_STEPS = [
  'Trykk på Del-knappen (firkanten med pil opp) nederst eller øverst i nettleseren.',
  'Bla ned og velg «Legg til på Hjem-skjerm».',
  'Trykk «Legg til». Åpne Korista fra hjem-skjermen etterpå.',
];
const OTHER_STEPS = [
  'Åpne menyen i nettleseren (tre prikker).',
  'Velg «Installer app» eller «Legg til på startskjermen».',
];

let originalMatchMedia: typeof window.matchMedia | undefined;

function setupMatchMedia(standalone: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: standalone && query === '(display-mode: standalone)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function setupUserAgent(userAgent: string): void {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

// Fires a beforeinstallprompt event the way the browser does and returns it for assertions.
function captureInstallPrompt() {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome: 'accepted' as const }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function renderInstallPage() {
  return render(
    <MemoryRouter initialEntries={['/install']}>
      <Routes>
        <Route path="/install" element={<InstallPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function renderMorePage() {
  return render(
    <MemoryRouter initialEntries={['/more']}>
      <Routes>
        <Route path="/more" element={<MorePage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeAll(() => {
  originalMatchMedia = window.matchMedia;
  listenForInstallPrompt();
});

beforeEach(() => {
  // Clears any install prompt left by an earlier test.
  act(() => {
    window.dispatchEvent(new Event('appinstalled'));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: originalMatchMedia,
  });
});

describe('InstallPage', () => {
  it('offers a button that calls the browser prompt when the browser allows it', async () => {
    setupMatchMedia(false);
    setupUserAgent(ANDROID_UA);
    const event = captureInstallPrompt();

    renderInstallPage();
    await userEvent.click(screen.getByRole('button', { name: INSTALL_BUTTON }));

    expect(event.prompt).toHaveBeenCalled();
  });

  it('shows the iOS steps and no button on an iPhone without a prompt', () => {
    setupMatchMedia(false);
    setupUserAgent(IPHONE_UA);

    renderInstallPage();

    expect(screen.getByText(INTRO_TEXT)).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    for (const step of IOS_STEPS) {
      expect(items).toContain(step);
    }
    expect(screen.queryByRole('button', { name: INSTALL_BUTTON })).not.toBeInTheDocument();
  });

  it('shows the general steps on other browsers without a prompt', () => {
    setupMatchMedia(false);
    setupUserAgent(ANDROID_UA);

    renderInstallPage();

    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    for (const step of OTHER_STEPS) {
      expect(items).toContain(step);
    }
  });

  it('shows the installed message when already in standalone mode', () => {
    setupMatchMedia(true);
    setupUserAgent(IPHONE_UA);

    renderInstallPage();

    expect(screen.getByText(INSTALLED_TEXT)).toBeInTheDocument();
  });
});

describe('MorePage install link', () => {
  it('links to the install page when not standalone', () => {
    setupMatchMedia(false);
    setupUserAgent(ANDROID_UA);

    renderMorePage();

    expect(screen.getByRole('link', { name: INSTALL_BUTTON })).toHaveAttribute('href', '/install');
  });

  it('hides the install link in standalone mode', () => {
    setupMatchMedia(true);
    setupUserAgent(IPHONE_UA);

    renderMorePage();

    expect(screen.queryByRole('link', { name: INSTALL_BUTTON })).not.toBeInTheDocument();
  });
});
