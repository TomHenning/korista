import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import { listMessages, markRead } from './api';
import { UnreadProvider, useUnread } from './UnreadProvider';

// Shared mock state. vi.hoisted runs before vi.mock, so the factory below can use it.
const mock = vi.hoisted(() => {
  type Call = { method: string; args: unknown[] };
  type FakeChannel = {
    on: (event: string, filter: unknown, handler: () => void) => FakeChannel;
    subscribe: () => FakeChannel;
  };

  const state = {
    calls: [] as Call[],
    queue: [] as Array<{ data: unknown; error: null }>,
    rpcResults: {} as Record<string, { data: unknown; error: null }>,
    rpcCalls: [] as Array<{ name: string; args: unknown }>,
    onHandler: null as (() => void) | null,
  };

  const CHAIN_METHODS = [
    'select',
    'eq',
    'is',
    'in',
    'lt',
    'order',
    'limit',
    'insert',
    'update',
    'delete',
    'upsert',
    'single',
    'maybeSingle',
  ];

  // A fresh chainable builder per call. Awaiting it consumes one queued result.
  function createBuilder(): Record<string, unknown> {
    const builder: Record<string, unknown> = {};
    for (const method of CHAIN_METHODS) {
      builder[method] = (...args: unknown[]) => {
        state.calls.push({ method, args });
        return builder;
      };
    }
    builder.then = (
      onFulfilled: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => {
      const result = state.queue.shift() ?? { data: [], error: null };
      return Promise.resolve(result).then(onFulfilled, onRejected);
    };
    return builder;
  }

  function fakeChannel(): FakeChannel {
    const ch: FakeChannel = {
      on: (_event, _filter, handler) => {
        state.onHandler = handler;
        return ch;
      },
      subscribe: () => ch,
    };
    return ch;
  }

  const supabase = {
    from: (table: string) => {
      state.calls.push({ method: 'from', args: [table] });
      return createBuilder();
    },
    rpc: (name: string, args?: unknown) => {
      state.rpcCalls.push({ name, args });
      const result = state.rpcResults[name] ?? { data: [], error: null };
      return Promise.resolve(result);
    },
    auth: {
      getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } }, error: null }),
    },
    channel: (_name: string) => fakeChannel(),
    removeChannel: vi.fn(),
  };

  return { state, supabase };
});

vi.mock('../../lib/supabase', () => ({ supabase: mock.supabase }));

// Badge API mocks must return Promises, because the provider calls .catch() on them.
const badge = {
  setAppBadge: vi.fn(() => Promise.resolve()),
  clearAppBadge: vi.fn(() => Promise.resolve()),
};

function queue(data: unknown) {
  mock.state.queue.push({ data, error: null });
}

function UnreadTotal() {
  const { total } = useUnread();
  return <p data-testid="total">{total}</p>;
}

beforeEach(() => {
  vi.clearAllMocks();
  badge.setAppBadge.mockImplementation(() => Promise.resolve());
  badge.clearAppBadge.mockImplementation(() => Promise.resolve());
  mock.state.calls.length = 0;
  mock.state.queue = [];
  mock.state.rpcResults = {};
  mock.state.rpcCalls.length = 0;
  mock.state.onHandler = null;
  Object.defineProperty(navigator, 'setAppBadge', { value: badge.setAppBadge, configurable: true });
  Object.defineProperty(navigator, 'clearAppBadge', { value: badge.clearAppBadge, configurable: true });
});

afterEach(() => {
  cleanup();
});

describe('listMessages', () => {
  it('returns messages oldest-to-newest', async () => {
    const rows = [
      {
        id: 'm2',
        group_id: 'g1',
        author_id: 'u1',
        body: 'Second message',
        parent_id: null,
        created_at: '2024-05-02T10:00:00Z',
        edited_at: null,
        author: { full_name: 'Kari', voice_part: 'T1' },
      },
      {
        id: 'm1',
        group_id: 'g1',
        author_id: 'u1',
        body: 'First message',
        parent_id: null,
        created_at: '2024-05-01T10:00:00Z',
        edited_at: null,
        author: { full_name: 'Kari', voice_part: 'T1' },
      },
    ];
    queue(rows);
    queue([]); // comment counts query

    const result = await listMessages('g1');

    expect(result.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(result[0].body).toBe('First message');
    expect(mock.state.calls).toContainEqual({ method: 'is', args: ['parent_id', null] });
    expect(mock.state.calls).toContainEqual({ method: 'limit', args: [30] });
  });

  it('passes the before cursor as an lt filter on created_at', async () => {
    queue([]);

    await listMessages('g1', '2024-05-02T10:00:00Z');

    const ltCall = mock.state.calls.find((c) => c.method === 'lt');
    expect(ltCall).toBeDefined();
    expect(ltCall!.args).toEqual(['created_at', '2024-05-02T10:00:00Z']);
  });
});

describe('markRead', () => {
  it('upserts message_reads with the current user and conflict target', async () => {
    await markRead('g1');

    const upsertCall = mock.state.calls.find((c) => c.method === 'upsert');
    expect(upsertCall).toBeDefined();

    const [row, options] = upsertCall!.args as [Record<string, unknown>, Record<string, unknown>];
    expect(row).toMatchObject({ group_id: 'g1', user_id: 'user-1' });
    expect(typeof row.last_read_at).toBe('string');
    expect(options).toEqual({ onConflict: 'group_id,user_id' });
  });
});

describe('UnreadProvider', () => {
  it('shows the total and sets the app badge', async () => {
    mock.state.rpcResults.unread_counts = {
      data: [
        { group_id: 'g1', unread: 2 },
        { group_id: 'g2', unread: 3 },
      ],
      error: null,
    };

    render(
      <UnreadProvider>
        <UnreadTotal />
      </UnreadProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('total').textContent).toBe('5');
    });
    await waitFor(() => {
      expect(badge.setAppBadge).toHaveBeenCalledWith(5);
    });
  });

  it('clears the app badge when there are no unread messages', async () => {
    mock.state.rpcResults.unread_counts = { data: [], error: null };

    render(
      <UnreadProvider>
        <UnreadTotal />
      </UnreadProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('total').textContent).toBe('0');
    });
    await waitFor(() => {
      expect(badge.clearAppBadge).toHaveBeenCalled();
    });
    expect(badge.setAppBadge).not.toHaveBeenCalled();
  });

  it('requests unread counts again on a realtime INSERT', async () => {
    mock.state.rpcResults.unread_counts = { data: [{ group_id: 'g1', unread: 1 }], error: null };

    render(
      <UnreadProvider>
        <UnreadTotal />
      </UnreadProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('total').textContent).toBe('1');
    });
    const countCalls = () => mock.state.rpcCalls.filter((c) => c.name === 'unread_counts').length;
    expect(countCalls()).toBe(1);

    await act(async () => {
      mock.state.onHandler?.();
    });

    await waitFor(() => {
      expect(countCalls()).toBe(2);
    });
  });
});
