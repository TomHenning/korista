import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Group, Message } from '../../types/db';
import ChannelPage from './ChannelPage';
import * as api from './api';
import type { MessageView } from './api';
import { formatRelative } from '../../lib/format';

const GROUP = 'test-group-id';

const unread = vi.hoisted(() => ({ refresh: vi.fn(), counts: {} as Record<string, number> }));
const auth = vi.hoisted(() => ({ isEditor: false }));

vi.mock('./api', () => ({
  PAGE_SIZE: 30,
  listMessages: vi.fn(),
  listMyGroups: vi.fn(),
  listComments: vi.fn(),
  sendMessage: vi.fn(),
  markRead: vi.fn(),
  subscribeToGroup: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
}));

vi.mock('./UnreadProvider', () => ({
  useUnread: () => ({ counts: unread.counts, total: 0, refresh: unread.refresh }),
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ user: { id: 'current-user' }, isEditor: auth.isEditor }),
}));

vi.mock('./MessageItem', () => ({
  __esModule: true,
  default: ({ message, grouped }: { message: MessageView; grouped?: boolean }) => (
    <div data-testid="message-item" data-grouped={String(!!grouped)}>
      <span>{message.author_name}</span>
      <span>{message.body}</span>
    </div>
  ),
}));

let counter = 0;
function makeMessage(overrides: Partial<MessageView> = {}): MessageView {
  counter += 1;
  return {
    id: `msg-${counter}`,
    group_id: GROUP,
    author_id: 'user-1',
    body: 'Test message',
    parent_id: null,
    created_at: '2024-01-01T10:00:00Z',
    edited_at: null,
    as_choir: false,
    author_name: 'Alice',
    author_voice_part: 'T1',
    author_avatar: null,
    comment_count: 0,
    ...overrides,
  };
}

function group(id: string, name: string, kind: Group['kind'] = 'custom'): Group {
  return { id, slug: id, name_nb: name, name_en: name, kind, voice_part: null, created_at: '2024-01-01T00:00:00Z' };
}

function renderChannel(path = `/messages/${GROUP}`) {
  const router = createMemoryRouter(
    [
      { path: '/messages', element: <ChannelPage /> },
      { path: '/messages/:groupId', element: <ChannelPage /> },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('ChannelPage', () => {
  beforeEach(() => {
    auth.isEditor = false;
    vi.clearAllMocks();
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([]));
    vi.mocked(api.listComments).mockImplementation(() => Promise.resolve([]));
    vi.mocked(api.markRead).mockImplementation(() => Promise.resolve());
    vi.mocked(api.subscribeToGroup).mockImplementation(() => () => {});
    vi.mocked(api.listMyGroups).mockImplementation(() => Promise.resolve([group(GROUP, 'Alle', 'all')]));
    unread.counts = {};
  });

  it('opens the first channel («Alle») when no group is in the URL', async () => {
    vi.mocked(api.listMyGroups).mockResolvedValue([group('g-all', 'Alle', 'all'), group('g-t1', '1. tenor', 'voice')]);
    const router = renderChannel('/messages');
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/g-all'));
    // The channel loads in an effect after the redirect, so wait for it too.
    await waitFor(() => expect(api.listMessages).toHaveBeenCalledWith('g-all'));
  });

  it('shows the groups as tabs, marking unread ones but not the open one', async () => {
    vi.mocked(api.listMyGroups).mockResolvedValue([
      group('g-all', 'Alle', 'all'),
      group('g-t1', '1. tenor', 'voice'),
      group('g-board', 'Styret'),
    ]);
    unread.counts = { 'g-all': 2, 'g-t1': 3 };
    renderChannel('/messages/g-all');

    const nav = await screen.findByRole('navigation', { name: 'Grupper' });
    const tabs = within(nav).getAllByRole('link');
    expect(tabs.map((a) => a.getAttribute('href'))).toEqual(['/messages/g-all', '/messages/g-t1', '/messages/g-board']);
    expect(tabs[0]).toHaveAttribute('aria-current', 'page');
    expect(within(tabs[0]).queryByText('2')).toBeNull();
    expect(within(tabs[1]).getByLabelText('3 uleste')).toHaveTextContent('3');
    expect(within(tabs[2]).queryByText(/\d/)).toBeNull();
  });

  it('switches channel from a tab', async () => {
    vi.mocked(api.listMyGroups).mockResolvedValue([group('g-all', 'Alle', 'all'), group('g-t1', '1. tenor', 'voice')]);
    const router = renderChannel('/messages/g-all');
    await userEvent.click(await screen.findByRole('link', { name: '1. tenor' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/g-t1'));
    await waitFor(() => expect(api.listMessages).toHaveBeenCalledWith('g-t1'));
  });

  it('hides the tabs when there is only one group', async () => {
    renderChannel();
    await screen.findByRole('log');
    expect(screen.queryByRole('navigation', { name: 'Grupper' })).toBeNull();
  });

  it('renders messages oldest first', async () => {
    const older = makeMessage({ body: 'Older message', author_name: 'Alice' });
    const newer = makeMessage({
      body: 'Newer message',
      author_name: 'Bob',
      created_at: '2024-01-01T11:00:00Z',
    });
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([older, newer]));

    renderChannel();

    const items = await screen.findAllByTestId('message-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Older message');
    expect(items[1]).toHaveTextContent('Newer message');
  });

  it('groups quick messages by one author and marks each new day', async () => {
    const first = makeMessage({ created_at: '2024-01-01T10:00:00Z' });
    const quickFollowUp = makeMessage({ created_at: '2024-01-01T10:02:00Z' });
    const otherAuthor = makeMessage({ author_id: 'user-2', created_at: '2024-01-01T10:03:00Z' });
    const nextDay = makeMessage({ author_id: 'user-2', created_at: '2024-01-02T10:04:00Z' });
    vi.mocked(api.listMessages).mockResolvedValue([first, quickFollowUp, otherAuthor, nextDay]);

    renderChannel();

    const items = await screen.findAllByTestId('message-item');
    expect(items.map((item) => item.dataset.grouped)).toEqual(['false', 'true', 'false', 'false']);
    expect(screen.getAllByText(formatRelative(first.created_at))).toHaveLength(1);
    expect(screen.getAllByText(formatRelative(nextDay.created_at))).toHaveLength(1);
  });

  it('the loadOlder button calls listMessages with groupId and oldest message created_at', async () => {
    const oldest = makeMessage({ body: 'Oldest message', created_at: '2024-01-01T10:00:00Z' });
    // A full first page, so there may be more.
    const page = [oldest, ...Array.from({ length: 29 }, () => makeMessage({ created_at: '2024-01-02T10:00:00Z' }))];
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve(page));

    renderChannel();

    const button = await screen.findByRole('button', { name: 'Last eldre' });
    await userEvent.click(button);

    await waitFor(() => {
      expect(api.listMessages).toHaveBeenCalledWith(GROUP, '2024-01-01T10:00:00Z');
    });
  });

  it('offers no "Last eldre" when the first page is not full', async () => {
    vi.mocked(api.listMessages).mockResolvedValue([makeMessage({ body: 'Only one' })]);
    renderChannel();
    await screen.findByText('Only one');
    expect(screen.queryByRole('button', { name: 'Last eldre' })).toBeNull();
  });

  it('sending a message appends it', async () => {
    const initial = makeMessage({ body: 'Initial message' });
    const sent = makeMessage({ body: 'New message' });
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([initial]));
    vi.mocked(api.sendMessage).mockImplementation(() => Promise.resolve(sent));

    renderChannel();
    await screen.findByText('Initial message');

    const textarea = screen.getByRole('textbox', { name: /Skriv en melding/ });
    await userEvent.type(textarea, 'New message');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(api.sendMessage).toHaveBeenCalledWith(GROUP, 'New message', undefined, false);
    });
    expect(await screen.findByText('New message')).toBeInTheDocument();
  });

  it('offers members no way to post as the choir', async () => {
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([]));
    renderChannel();
    await screen.findByRole('textbox', { name: /Skriv en melding/ });
    expect(screen.queryByRole('checkbox', { name: /Send som/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ny avstemning' })).not.toBeInTheDocument();
  });

  it('lets an editor start a poll in the open group', async () => {
    auth.isEditor = true;
    renderChannel();
    const link = await screen.findByRole('link', { name: 'Ny avstemning' });
    expect(link).toHaveAttribute('href', `/polls/new?group=${GROUP}`);
  });

  it('lets an editor post one message as the choir', async () => {
    auth.isEditor = true;
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([]));
    vi.mocked(api.sendMessage).mockImplementation(() => Promise.resolve(makeMessage({ as_choir: true })));
    renderChannel();

    const asChoir = await screen.findByRole('checkbox', { name: /Send som/ });
    await userEvent.click(asChoir);
    await userEvent.type(screen.getByRole('textbox', { name: /Skriv en melding/ }), 'Rehearsal moved');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith(GROUP, 'Rehearsal moved', undefined, true));
    // Unticked again, so the next message is not sent in the choir's name by mistake.
    await waitFor(() => expect(asChoir).not.toBeChecked());
  });

  it('a realtime INSERT appends a message', async () => {
    const initial = makeMessage({ body: 'Initial message' });
    vi.mocked(api.listMessages).mockImplementation(() => Promise.resolve([initial]));

    const handlers: Array<(type: 'INSERT' | 'UPDATE' | 'DELETE', row: Message) => void> = [];
    vi.mocked(api.subscribeToGroup).mockImplementation((_groupId, handler) => {
      handlers.push(handler);
      return () => {};
    });

    renderChannel();
    await screen.findByText('Initial message');

    const handler = handlers[0];
    if (!handler) throw new Error('no realtime handler subscribed');

    const incoming = makeMessage({
      id: 'msg-rt',
      body: 'Realtime message',
      author_name: 'Bob',
      author_id: 'user-2',
      created_at: '2024-01-01T11:00:00Z',
    });
    act(() => {
      handler('INSERT', incoming);
    });

    expect(await screen.findByText('Realtime message')).toBeInTheDocument();
  });

  it('markRead is called with groupId on open', async () => {
    renderChannel();

    await waitFor(() => {
      expect(api.markRead).toHaveBeenCalledWith(GROUP);
    });
  });
});
