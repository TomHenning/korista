// Vitest tests for src/lib/push.ts. No network: Supabase, the service worker,
// PushManager and Notification are all stubbed.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import {
  isPushSupported,
  getPushState,
  enablePush,
  disablePush,
} from './push';

const mocks = vi.hoisted(() => {
  const deleteEq = vi.fn();
  const deleteFn = vi.fn(() => ({ eq: deleteEq }));
  const insert = vi.fn();
  const maybeSingle = vi.fn();
  const selectEq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq: selectEq }));
  return {
    getUser: vi.fn(),
    insert,
    deleteEq,
    deleteFn,
    maybeSingle,
    selectEq,
    from: vi.fn(() => ({ insert, delete: deleteFn, select })),
  };
});

vi.mock('./supabase', () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
    from: mocks.from,
  },
}));

interface FakeSub {
  endpoint: string;
  toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
  unsubscribe: Mock;
}

interface FakeReg {
  pushManager: {
    getSubscription: Mock;
    subscribe: Mock;
  };
}

interface FakeNotification {
  permission: string;
  requestPermission: Mock;
}

let reg: FakeReg;
let notif: FakeNotification;

function makeSub(): FakeSub {
  return {
    endpoint: 'https://push.example/abc',
    toJSON: () => ({
      endpoint: 'https://push.example/abc',
      keys: { p256dh: 'p', auth: 'a' },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

function installPushApis(): void {
  Object.defineProperty(window, 'PushManager', {
    configurable: true,
    writable: true,
    value: class {},
  });
  Object.defineProperty(window, 'Notification', {
    configurable: true,
    writable: true,
    value: notif,
  });
  if (globalThis !== window) {
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: notif,
    });
  }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(reg) },
  });
}

function removePushApis(): void {
  Reflect.deleteProperty(window, 'PushManager');
  Reflect.deleteProperty(window, 'Notification');
  Reflect.deleteProperty(globalThis, 'Notification');
  Reflect.deleteProperty(navigator, 'serviceWorker');
}

beforeEach(() => {
  vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'AQAB');

  reg = {
    pushManager: {
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn(),
    },
  };
  notif = {
    permission: 'granted',
    requestPermission: vi.fn().mockResolvedValue('granted'),
  };

  mocks.getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  mocks.deleteEq.mockResolvedValue({ error: null });
  mocks.insert.mockResolvedValue({ error: null });
  mocks.maybeSingle.mockResolvedValue({ data: { endpoint: 'https://push.example/abc' }, error: null });

  installPushApis();
});

afterEach(() => {
  removePushApis();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('isPushSupported', () => {
  it('returns true when all APIs exist', () => {
    expect(isPushSupported()).toBe(true);
  });

  it('returns false when PushManager is missing', () => {
    Reflect.deleteProperty(window, 'PushManager');
    expect(isPushSupported()).toBe(false);
  });
});

describe('getPushState', () => {
  it('returns "unsupported" when PushManager is missing', async () => {
    Reflect.deleteProperty(window, 'PushManager');
    expect(await getPushState()).toBe('unsupported');
  });

  it('returns "denied" when permission is denied', async () => {
    notif.permission = 'denied';
    expect(await getPushState()).toBe('denied');
  });

  it('returns "off" when there is no subscription', async () => {
    reg.pushManager.getSubscription.mockResolvedValue(null);
    expect(await getPushState()).toBe('off');
  });

  it('returns "on" when the subscription is stored on the server', async () => {
    reg.pushManager.getSubscription.mockResolvedValue(makeSub());
    expect(await getPushState()).toBe('on');
    expect(mocks.selectEq).toHaveBeenCalledWith('endpoint', 'https://push.example/abc');
  });

  it('returns "off" when the browser is subscribed but the server has no row', async () => {
    reg.pushManager.getSubscription.mockResolvedValue(makeSub());
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await getPushState()).toBe('off');
  });

  it('throws when the server cannot be asked', async () => {
    reg.pushManager.getSubscription.mockResolvedValue(makeSub());
    mocks.maybeSingle.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await expect(getPushState()).rejects.toThrow('offline');
  });

  it('returns "unavailable" when the service worker never becomes ready', async () => {
    vi.useFakeTimers();
    try {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { ready: new Promise(() => {}) },
      });
      const state = getPushState();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await state).toBe('unavailable');
      expect(reg.pushManager.getSubscription).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('enablePush', () => {
  it('throws when push is not supported', async () => {
    Reflect.deleteProperty(window, 'PushManager');
    await expect(enablePush()).rejects.toThrow('push not supported');
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it('throws when the VAPID key is empty', async () => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '');
    await expect(enablePush()).rejects.toThrow('missing VAPID key');
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it('throws when permission is denied and does not subscribe', async () => {
    notif.requestPermission.mockResolvedValue('denied');
    await expect(enablePush()).rejects.toThrow('push permission not granted');
    expect(reg.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it('subscribes with userVisibleOnly true, replaces an earlier row and inserts the new one', async () => {
    reg.pushManager.subscribe.mockResolvedValue(makeSub());

    await enablePush();

    expect(reg.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    });
    expect(mocks.from).toHaveBeenCalledWith('push_subscriptions');
    expect(mocks.deleteEq).toHaveBeenCalledWith('endpoint', 'https://push.example/abc');
    expect(mocks.insert).toHaveBeenCalledWith({
      user_id: 'u1',
      endpoint: 'https://push.example/abc',
      p256dh: 'p',
      auth: 'a',
      user_agent: expect.any(String),
    });
    expect(mocks.deleteEq.mock.invocationCallOrder[0]).toBeLessThan(mocks.insert.mock.invocationCallOrder[0]!);
  });

  it('throws when the server refuses the row', async () => {
    reg.pushManager.subscribe.mockResolvedValue(makeSub());
    mocks.insert.mockResolvedValue({ error: { message: 'permission denied' } });
    await expect(enablePush()).rejects.toThrow('permission denied');
  });

  it('does not insert when removing the earlier row fails', async () => {
    reg.pushManager.subscribe.mockResolvedValue(makeSub());
    mocks.deleteEq.mockResolvedValue({ error: { message: 'offline' } });
    await expect(enablePush()).rejects.toThrow('offline');
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});

describe('disablePush', () => {
  it('does nothing when there is no subscription', async () => {
    reg.pushManager.getSubscription.mockResolvedValue(null);
    await disablePush();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('unsubscribes and deletes the row by endpoint', async () => {
    const sub = makeSub();
    reg.pushManager.getSubscription.mockResolvedValue(sub);

    await disablePush();

    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(mocks.from).toHaveBeenCalledWith('push_subscriptions');
    expect(mocks.deleteFn).toHaveBeenCalled();
    expect(mocks.deleteEq).toHaveBeenCalledWith('endpoint', 'https://push.example/abc');
  });
});
