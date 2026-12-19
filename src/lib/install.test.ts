import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { listenForInstallPrompt, useInstallPrompt } from './install';

function fireInstallPrompt() {
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome: 'accepted' as const }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

beforeAll(() => {
  listenForInstallPrompt();
});

beforeEach(() => {
  // The captured event is module state: start each test without one
  act(() => {
    window.dispatchEvent(new Event('appinstalled'));
  });
});

describe('useInstallPrompt', () => {
  it('captures the browser event and keeps the browser from showing its own banner', () => {
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.canPrompt).toBe(false);

    const event = fireInstallPrompt();

    expect(event.defaultPrevented).toBe(true);
    expect(result.current.canPrompt).toBe(true);
  });

  it('prompt() shows the browser dialog once, then the event is used up', async () => {
    const event = fireInstallPrompt();
    const { result } = renderHook(() => useInstallPrompt());

    await act(async () => {
      await result.current.prompt();
    });

    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(result.current.canPrompt).toBe(false);
  });

  it('forgets the event when the app has been installed', () => {
    fireInstallPrompt();
    const { result } = renderHook(() => useInstallPrompt());
    expect(result.current.canPrompt).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });

    expect(result.current.canPrompt).toBe(false);
  });
});
