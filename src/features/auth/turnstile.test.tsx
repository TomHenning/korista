import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { Turnstile } from './Turnstile';

describe('Turnstile', () => {
  it('loads Cloudflare’s script once, renders the widget and passes on its tokens', async () => {
    type Options = { sitekey: string; callback: (t: string) => void; 'expired-callback': () => void };
    let options: Options | undefined;
    const remove = vi.fn();
    window.turnstile = {
      render: vi.fn((_el: HTMLElement, o: Options) => {
        options = o;
        return 'widget-1';
      }),
      remove,
    } as unknown as NonNullable<typeof window.turnstile>;
    const onToken = vi.fn();

    const { unmount } = render(<Turnstile siteKey="site-key" onToken={onToken} />);
    const scripts = document.head.querySelectorAll('script[src^="https://challenges.cloudflare.com/turnstile/"]');
    expect(scripts).toHaveLength(1);
    await act(async () => {
      scripts[0]?.dispatchEvent(new Event('load'));
    });

    expect(options?.sitekey).toBe('site-key');
    act(() => options?.callback('token-1'));
    expect(onToken).toHaveBeenLastCalledWith('token-1');
    act(() => options?.['expired-callback']());
    expect(onToken).toHaveBeenLastCalledWith(null);

    unmount();
    expect(remove).toHaveBeenCalledWith('widget-1');
  });
});
