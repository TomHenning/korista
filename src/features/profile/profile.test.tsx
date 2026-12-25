import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { AuthContextValue } from '../../lib/auth';
import type { Profile } from '../../types/db';
import ProfilePage from './ProfilePage';
import MorePage from './MorePage';
import * as api from './api';
import * as authModule from '../../lib/auth';
import * as push from '../../lib/push';
import * as i18nModule from '../../i18n';

vi.mock('./api', () => ({
  fetchOwnProfile: vi.fn(),
  updateOwnProfile: vi.fn(),
  downloadMyData: vi.fn(),
  deleteAccount: vi.fn(),
  calendarFeedStatus: vi.fn(),
  rotateCalendarFeed: vi.fn(),
  revokeCalendarFeed: vi.fn(),
}));

vi.mock('../../lib/auth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../lib/push', () => ({
  isPushSupported: vi.fn(),
  isIosNeedingInstall: vi.fn(),
  getPushState: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
}));

vi.mock('../../i18n', () => ({
  setLanguage: vi.fn(),
}));

const mockProfile: Profile = {
  id: 'user-123',
  full_name: 'Test User',
  email: 'test@example.com',
  phone: null,
  voice_part: 'T1',
  role: 'member',
  status: 'active',
  locale: 'nb',
  approval_requested_at: null,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
};

const mockUser = { id: 'user-123', email: 'test@example.com' } as unknown as User;
const mockSession = { access_token: 'token-abc' } as unknown as Session;

function authValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: mockSession,
    user: mockUser,
    profile: mockProfile,
    loading: false,
    isActive: true,
    isEditor: false,
    isAdmin: false,
    realRole: 'member',
    viewRole: 'member',
    setViewRole: vi.fn(),
    signInWithProvider: vi.fn(async () => {}),
    signInWithEmail: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
    refreshProfile: vi.fn(async () => {}),
    ...overrides,
  };
}

function setAuth(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  const value = authValue(overrides);
  vi.mocked(authModule.useAuth).mockReturnValue(value);
  return value;
}

function renderAt(ui: ReactElement, path: string) {
  return render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  setAuth();
  vi.mocked(api.fetchOwnProfile).mockResolvedValue(mockProfile);
  vi.mocked(api.updateOwnProfile).mockResolvedValue(undefined);
  vi.mocked(api.downloadMyData).mockResolvedValue({
    profile: mockProfile,
    attendance: [],
    annotations: [],
    messages: [],
  });
  vi.mocked(api.deleteAccount).mockResolvedValue(undefined);
  vi.mocked(api.calendarFeedStatus).mockResolvedValue(false);
  vi.mocked(api.rotateCalendarFeed).mockResolvedValue('https://files.example/calendar-feed/private-token.ics');
  vi.mocked(api.revokeCalendarFeed).mockResolvedValue(undefined);
  vi.mocked(push.isPushSupported).mockReturnValue(true);
  vi.mocked(push.isIosNeedingInstall).mockReturnValue(false);
  vi.mocked(push.getPushState).mockResolvedValue('off');
  vi.mocked(push.enablePush).mockResolvedValue(undefined);
  vi.mocked(push.disablePush).mockResolvedValue(undefined);
  vi.mocked(i18nModule.setLanguage).mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
});

describe('Saving the profile', () => {
  it('saves the new name with phone null when no phone is typed', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    const nameInput = screen.getByLabelText('Fullt navn');
    await user.clear(nameInput);
    await user.type(nameInput, 'New Name');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => {
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', {
        full_name: 'New Name',
        phone: null,
        voice_part: 'T1',
      });
    });
    expect(await screen.findByText('Lagret')).toBeInTheDocument();
  });

  it('saves a typed phone number', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    const nameInput = screen.getByLabelText('Fullt navn');
    await user.clear(nameInput);
    await user.type(nameInput, 'Updated Name');
    await user.type(screen.getByLabelText('Telefon'), '12345678');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => {
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', {
        full_name: 'Updated Name',
        phone: '12345678',
        voice_part: 'T1',
      });
    });
  });

  it('lets the member change their own voice part', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    const select = screen.getByLabelText('Stemme');
    expect(select).toHaveValue('T1');
    await user.selectOptions(select, '2. bass');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => {
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', expect.objectContaining({ voice_part: 'B2' }));
    });
  });

  it('lets the member clear their voice part', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.selectOptions(screen.getByLabelText('Stemme'), 'Ingen');
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    await waitFor(() => {
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', expect.objectContaining({ voice_part: null }));
    });
  });

  it('shows the name-required error and does not save a blank name', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.clear(screen.getByLabelText('Fullt navn'));
    await user.click(screen.getByRole('button', { name: 'Lagre' }));

    expect(await screen.findByText('Navn må fylles ut')).toBeInTheDocument();
    expect(api.updateOwnProfile).not.toHaveBeenCalled();
  });

  it('keeps Lagre disabled while nothing has changed', () => {
    renderAt(<ProfilePage />, '/profile');

    expect(screen.getByRole('button', { name: 'Lagre' })).toBeDisabled();
  });
});

describe('Language switch', () => {
  it('switches to English with setLanguage and saves locale en', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'English' }));

    await waitFor(() => {
      expect(i18nModule.setLanguage).toHaveBeenCalledWith('en');
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', { locale: 'en' });
    });
  });

  it('switches back to Norsk when the profile is in English', async () => {
    const user = userEvent.setup();
    setAuth({ profile: { ...mockProfile, locale: 'en' } });
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Norsk' }));

    await waitFor(() => {
      expect(i18nModule.setLanguage).toHaveBeenCalledWith('nb');
      expect(api.updateOwnProfile).toHaveBeenCalledWith('user-123', { locale: 'nb' });
    });
  });
});

describe('Push toggle states', () => {
  it('shows the unsupported text when push is not supported', async () => {
    vi.mocked(push.isPushSupported).mockReturnValue(false);
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText('Denne nettleseren støtter ikke varsler.')).toBeInTheDocument();
  });

  it('shows a checking text until the notification state is known', async () => {
    vi.mocked(push.getPushState).mockReturnValue(new Promise(() => {}));
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText('Sjekker varsler …')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Slå på varsler' })).not.toBeInTheDocument();
  });

  it('explains when notifications are unavailable', async () => {
    vi.mocked(push.getPushState).mockResolvedValue('unavailable');
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText(/varsler er ikke tilgjengelige akkurat nå/i)).toBeInTheDocument();
    expect(screen.queryByText('Sjekker varsler …')).not.toBeInTheDocument();
  });

  it('shows the blocked text when the browser blocks notifications', async () => {
    vi.mocked(push.getPushState).mockResolvedValue('denied');
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText(/varsler er blokkert i nettleseren/i)).toBeInTheDocument();
  });

  it('shows the on text and the disable button when push is on', async () => {
    vi.mocked(push.getPushState).mockResolvedValue('on');
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText('Varsler er på.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Slå av varsler' })).toBeInTheDocument();
  });

  it('shows the off text and the enable button when push is off', async () => {
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText('Varsler er av.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Slå på varsler' })).toBeInTheDocument();
  });

  it('calls enablePush when clicking Slå på varsler', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Slå på varsler' }));

    await waitFor(() => {
      expect(push.enablePush).toHaveBeenCalled();
    });
  });

  it('calls disablePush when clicking Slå av varsler', async () => {
    const user = userEvent.setup();
    vi.mocked(push.getPushState).mockResolvedValue('on');
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Slå av varsler' }));

    await waitFor(() => {
      expect(push.disablePush).toHaveBeenCalled();
    });
  });

  it('shows the iOS hint when push is on and the app is not installed', async () => {
    vi.mocked(push.getPushState).mockResolvedValue('on');
    vi.mocked(push.isIosNeedingInstall).mockReturnValue(true);
    renderAt(<ProfilePage />, '/profile');

    expect(
      await screen.findByText('Legg appen til på Hjem-skjermen for å få varsler')
    ).toBeInTheDocument();
  });

  it('shows the iOS hint in the needs-install state', async () => {
    vi.mocked(push.getPushState).mockResolvedValue('needs-install');
    vi.mocked(push.isIosNeedingInstall).mockReturnValue(true);
    renderAt(<ProfilePage />, '/profile');

    expect(
      await screen.findByText('Legg appen til på Hjem-skjermen for å få varsler')
    ).toBeInTheDocument();
  });
});

describe('Delete account', () => {
  it('opens the confirmation dialog', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Slett kontoen min' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Slette kontoen?')).toBeInTheDocument();
  });

  it('keeps the confirm button disabled until SLETT is typed exactly', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Slett kontoen min' }));

    const confirmButton = await screen.findByRole('button', { name: 'Slett kontoen' });
    expect(confirmButton).toBeDisabled();

    const input = screen.getByLabelText('Skriv SLETT for å bekrefte.');
    await user.type(input, 'SLET');
    expect(confirmButton).toBeDisabled();

    await user.type(input, 'T');
    expect(confirmButton).toBeEnabled();
  });

  it('calls deleteAccount with the access token and signOut after confirming', async () => {
    const user = userEvent.setup();
    const value = setAuth();
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Slett kontoen min' }));
    await user.type(screen.getByLabelText('Skriv SLETT for å bekrefte.'), 'SLETT');
    await user.click(await screen.findByRole('button', { name: 'Slett kontoen' }));

    await waitFor(() => {
      expect(api.deleteAccount).toHaveBeenCalledWith('token-abc');
      expect(value.signOut).toHaveBeenCalled();
    });
  });

  it('closes the dialog when clicking Avbryt', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Slett kontoen min' }));
    await user.click(await screen.findByRole('button', { name: 'Avbryt' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(api.deleteAccount).not.toHaveBeenCalled();
  });
});

describe('Download my data', () => {
  it('fetches the data and triggers a JSON download', async () => {
    const user = userEvent.setup();
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderAt(<ProfilePage />, '/profile');

    await user.click(screen.getByRole('button', { name: 'Last ned mine data' }));

    await waitFor(() => {
      expect(api.downloadMyData).toHaveBeenCalledWith('user-123');
      expect(clickSpy).toHaveBeenCalled();
    });

    clickSpy.mockRestore();
  });
});

describe('Calendar subscription', () => {
  it('creates a private feed URL and can revoke the subscription', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Opprett abonnementslenke' }));
    expect(await screen.findByLabelText('Privat abonnementslenke')).toHaveValue(
      'https://files.example/calendar-feed/private-token.ics',
    );
    expect(screen.getByText(/ikke oppmøter eller medlemmenes svar/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tilbakekall lenken' }));
    await waitFor(() => {
      expect(api.revokeCalendarFeed).toHaveBeenCalledWith('token-abc');
    });
    expect(await screen.findByRole('button', { name: 'Opprett abonnementslenke' })).toBeInTheDocument();
  });

  it('offers a native calendar link and copies the HTTPS fallback by keyboard', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Opprett abonnementslenke' }));

    expect(await screen.findByRole('link', { name: 'Abonner i kalenderappen' })).toHaveAttribute(
      'href',
      'webcal://files.example/calendar-feed/private-token.ics',
    );
    const httpsUrl = 'https://files.example/calendar-feed/private-token.ics';
    expect(screen.getByLabelText('Privat abonnementslenke')).toHaveValue(httpsUrl);
    expect(screen.getByText(/Hvis ingen av dem virker, kopier HTTPS-adressen ovenfor/i))
      .toBeInTheDocument();

    const copyButton = screen.getByRole('button', { name: 'Kopier lenken' });
    copyButton.focus();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(httpsUrl));
    expect(await screen.findByRole('status')).toHaveTextContent('Kalenderlenken er kopiert.');
  });

  it('offers Google Calendar and Outlook links that carry the feed URL', async () => {
    const user = userEvent.setup();
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Opprett abonnementslenke' }));

    const google = await screen.findByRole('link', { name: 'Legg til i Google Kalender' });
    expect(google).toHaveAttribute(
      'href',
      'https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Ffiles.example%2Fcalendar-feed%2Fprivate-token.ics',
    );
    const outlook = screen.getByRole('link', { name: 'Legg til i Outlook' });
    expect(outlook).toHaveAttribute(
      'href',
      'https://outlook.live.com/calendar/0/addfromweb?url=https%3A%2F%2Ffiles.example%2Fcalendar-feed%2Fprivate-token.ics&name=Koret',
    );
    for (const link of [google, outlook]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('announces clipboard failures and retains the selectable HTTPS URL', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('Clipboard denied')) },
    });
    renderAt(<ProfilePage />, '/profile');

    await user.click(await screen.findByRole('button', { name: 'Opprett abonnementslenke' }));
    await user.click(screen.getByRole('button', { name: 'Kopier lenken' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Kunne ikke kopiere lenken. Merk og kopier HTTPS-adressen i stedet.',
    );
    expect(screen.getByLabelText('Privat abonnementslenke')).toHaveValue(
      'https://files.example/calendar-feed/private-token.ics',
    );
  });

  it('shows an active subscription without recovering its secret URL', async () => {
    vi.mocked(api.calendarFeedStatus).mockResolvedValue(true);
    renderAt(<ProfilePage />, '/profile');

    expect(await screen.findByText('Lenken vises bare når den opprettes. Opprett en ny hvis du ikke lenger har den; den gamle slutter da å virke.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Opprett ny lenke' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tilbakekall lenken' })).toBeInTheDocument();
  });
});

describe('MorePage', () => {
  it('shows Profil and Avstemninger but not admin links for a member', () => {
    setAuth();
    renderAt(<MorePage />, '/more');

    expect(screen.getByRole('link', { name: 'Profil' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Avstemninger' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Medlemmer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Invitasjonskoder' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Grupper' })).not.toBeInTheDocument();
  });

  it('shows the admin links with the right hrefs for an admin', () => {
    setAuth({
      isAdmin: true,
      isEditor: true,
      profile: { ...mockProfile, role: 'admin' },
    });
    renderAt(<MorePage />, '/more');

    expect(screen.getByRole('link', { name: 'Medlemmer' })).toHaveAttribute('href', '/admin/members');
    expect(screen.getByRole('link', { name: 'Invitasjonskoder' })).toHaveAttribute(
      'href',
      '/admin/codes'
    );
    expect(screen.getByRole('link', { name: 'Grupper' })).toHaveAttribute('href', '/admin/groups');
  });

  it('shows the app version', () => {
    setAuth();
    renderAt(<MorePage />, '/more');

    expect(screen.getByText('Appversjon')).toBeInTheDocument();
    expect(screen.getByText(/^\d+\.\d+\.\d+$/)).toBeInTheDocument();
  });

  it('signs out when clicking Logg ut', async () => {
    const user = userEvent.setup();
    const value = setAuth();
    renderAt(<MorePage />, '/more');

    await user.click(screen.getByRole('button', { name: 'Logg ut' }));

    await waitFor(() => {
      expect(value.signOut).toHaveBeenCalled();
    });
  });
});
