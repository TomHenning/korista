import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AvatarPicture } from '../components';

vi.mock('./supabase', () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
  }),
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
const link = (id: string, v: string) => `https://files.example/avatars/${id}?exp=${exp}&sig=ab&v=${v}`;

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubEnv('VITE_FILES_API_URL', 'https://files.example');
  fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const ids = JSON.parse(String(init.body)).ids as string[];
    const links = Object.fromEntries(ids.filter((id) => id !== C).map((id) => [id, link(id, 'v1')]));
    return Response.json({ links });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('AvatarPicture', () => {
  it('fetches the links for all pictures on a page in one request, with the member’s token', async () => {
    render(
      <>
        <AvatarPicture userId={A} version="v1" fallback={<span>AA</span>} />
        <AvatarPicture userId={B} version="v1" fallback={<span>BB</span>} />
        <AvatarPicture userId={C} version="v1" fallback={<span>CC</span>} />
        <AvatarPicture userId={B} version={null} fallback={<span>no picture</span>} />
      </>,
    );
    await waitFor(() => expect(document.querySelectorAll('img')).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://files.example/avatars/links');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok');
    expect(JSON.parse(String(init.body)).ids.sort()).toEqual([A, B, C].sort());
    // No link (not visible, or gone): the fallback stays
    expect(screen.getByText('CC')).toBeInTheDocument();
    expect(screen.getByText('no picture')).toBeInTheDocument();
    expect(screen.queryByText('AA')).toBeNull();
  });

  it('reuses a link it already has, and shows the fallback if the picture fails to load', async () => {
    const first = render(<AvatarPicture userId={A} version="v1" fallback="AA" />);
    await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
    first.unmount();
    const calls = fetchMock.mock.calls.length;

    render(<AvatarPicture userId={A} version="v1" fallback="AA" />);
    const img = document.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe(link(A, 'v1'));
    expect(img.alt).toBe('');
    expect(fetchMock.mock.calls.length).toBe(calls);

    fireEvent.error(img);
    expect(screen.getByText('AA')).toBeInTheDocument();
  });

  it('shows the fallback when the Worker cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    render(<AvatarPicture userId={B} version="v9" fallback="BB" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText('BB')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
