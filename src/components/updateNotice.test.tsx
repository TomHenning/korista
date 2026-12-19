import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pwa } from '../test/pwaRegister';
import { RELOAD_FALLBACK_MS, UpdateNotice, page } from './UpdateNotice';

afterEach(() => {
  pwa.needRefresh = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('UpdateNotice', () => {
  it('stays hidden while the app is up to date', () => {
    render(<UpdateNotice />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('offers the new version, and updates or hides on request', async () => {
    pwa.needRefresh = true;
    const update = vi.spyOn(pwa, 'updateServiceWorker');
    render(<UpdateNotice />);

    expect(screen.getByRole('status')).toHaveTextContent('Ny versjon er klar');
    await userEvent.click(screen.getByRole('button', { name: 'Oppdater nå' }));
    expect(update).toHaveBeenCalledWith(true);

    await userEvent.click(screen.getByRole('button', { name: 'Ikke nå' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows that it is updating, and reloads the page itself if the new version does not', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    pwa.needRefresh = true;
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => {});
    render(<UpdateNotice />);

    const button = screen.getByRole('button', { name: 'Oppdater nå' });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(reload).not.toHaveBeenCalled();

    vi.advanceTimersByTime(RELOAD_FALLBACK_MS);
    expect(reload).toHaveBeenCalledOnce();
  });
});
