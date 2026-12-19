import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Session } from '@supabase/supabase-js';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { AuthContextValue } from '../../lib/auth';
import type { Profile } from '../../types/db';
import { AvatarSection } from './AvatarSection';
import * as authModule from '../../lib/auth';
import * as avatars from '../../lib/avatars';

vi.mock('../../lib/auth', () => ({ useAuth: vi.fn() }));
vi.mock('../../lib/avatars', () => ({
  AVATAR_INPUT_MAX_BYTES: 1000,
  resizeAvatar: vi.fn(),
  uploadAvatar: vi.fn(),
  copyGooglePicture: vi.fn(),
  removeAvatar: vi.fn(),
  useAvatarUrl: () => null,
}));

const profile = {
  id: 'user-1',
  full_name: 'Kari Nordmann',
  avatar_version: null,
} as Profile;

let refreshProfile: ReturnType<typeof vi.fn>;

function setAuth(opts: { picture?: boolean; google?: boolean } = {}) {
  refreshProfile = vi.fn(async () => {});
  const identities = [{ provider: opts.google ? 'google' : 'azure' }];
  vi.mocked(authModule.useAuth).mockReturnValue({
    profile: { ...profile, avatar_version: opts.picture ? 'v1' : null },
    session: { user: { identities } } as unknown as Session,
    refreshProfile,
  } as unknown as AuthContextValue);
}

const photo = () => new File([new Uint8Array(10)], 'me.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  vi.resetAllMocks();
});

describe('the profile picture', () => {
  it('scales the chosen photo, uploads it and loads the profile again', async () => {
    setAuth();
    const small = new Blob(['x'], { type: 'image/webp' });
    vi.mocked(avatars.resizeAvatar).mockResolvedValue(small);
    vi.mocked(avatars.uploadAvatar).mockResolvedValue(undefined);
    render(<AvatarSection />);

    expect(screen.getByText('KN')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fjern bildet' })).toBeNull();
    await userEvent.upload(screen.getByLabelText('Velg profilbilde'), photo());

    expect(avatars.uploadAvatar).toHaveBeenCalledWith(small);
    await waitFor(() => expect(refreshProfile).toHaveBeenCalled());
  });

  it('refuses a huge file before reading it, and says when a file is not a picture it can read', async () => {
    setAuth();
    render(<AvatarSection />);
    await userEvent.upload(screen.getByLabelText('Velg profilbilde'), new File([new Uint8Array(2000)], 'big.jpg', { type: 'image/jpeg' }));
    expect(screen.getByText('Bildet er for stort. Velg et bilde under 20 MB.')).toBeInTheDocument();
    expect(avatars.resizeAvatar).not.toHaveBeenCalled();

    vi.mocked(avatars.resizeAvatar).mockRejectedValue(new Error('decode'));
    await userEvent.upload(screen.getByLabelText('Velg profilbilde'), photo());
    expect(await screen.findByText('Kunne ikke lese bildet. Prøv et JPEG- eller PNG-bilde.')).toBeInTheDocument();
    expect(avatars.uploadAvatar).not.toHaveBeenCalled();
  });

  it('offers the Google picture only to members with a Google login', async () => {
    setAuth();
    const { unmount } = render(<AvatarSection />);
    expect(screen.queryByRole('button', { name: 'Bruk bildet fra Google-kontoen' })).toBeNull();
    unmount();

    setAuth({ google: true });
    vi.mocked(avatars.copyGooglePicture).mockResolvedValue(undefined);
    render(<AvatarSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Bruk bildet fra Google-kontoen' }));
    expect(avatars.copyGooglePicture).toHaveBeenCalled();
    await waitFor(() => expect(refreshProfile).toHaveBeenCalled());
  });

  it('removes a picture, and says so when it cannot', async () => {
    setAuth({ picture: true });
    vi.mocked(avatars.removeAvatar).mockRejectedValue(new Error('offline'));
    render(<AvatarSection />);
    expect(screen.getByRole('button', { name: 'Bytt bilde' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fjern bildet' }));
    expect(await screen.findByText('Kunne ikke fjerne bildet.')).toBeInTheDocument();
    expect(refreshProfile).not.toHaveBeenCalled();
  });
});
