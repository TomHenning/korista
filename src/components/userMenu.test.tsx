import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserMenu, initials } from './UserMenu';
import { BottomNav } from './BottomNav';
import { setThemePref } from '../lib/theme';

const signOut = vi.fn().mockResolvedValue(undefined);
const auth = vi.hoisted(() => ({
  realRole: 'member' as 'member' | 'editor' | 'admin',
  viewRole: 'member' as 'member' | 'editor' | 'admin',
  setViewRole: (() => {}) as (r: string | null) => void,
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    profile: { full_name: 'Kari Nordmann', email: 'kari@example.org' },
    signOut,
    ...auth,
  }),
}));

function renderMenu() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<UserMenu />} />
        <Route path="/login" element={<p>login page</p>} />
        <Route path="/profile" element={<p>profile page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(() => {
  setThemePref('system');
  auth.realRole = 'member';
  auth.viewRole = 'member';
});

describe('initials', () => {
  it('uses the first and last name', () => {
    expect(initials('Tom Henning Strøm')).toBe('TS');
    expect(initials('kari')).toBe('K');
    expect(initials('  ')).toBe('?');
    expect(initials(null)).toBe('?');
  });
});

describe('UserMenu', () => {
  it('shows initials and opens a menu with name and e-mail', async () => {
    const user = userEvent.setup();
    renderMenu();
    const button = screen.getByRole('button', { name: 'Åpne brukermeny' });
    expect(button).toHaveTextContent('KN');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Kari Nordmann')).toBeInTheDocument();
    expect(screen.getByText('kari@example.org')).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByText('kari@example.org')).not.toBeInTheDocument();
  });

  it('links to the profile page', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    await user.click(screen.getByRole('link', { name: 'Profil' }));
    expect(await screen.findByText('profile page')).toBeInTheDocument();
  });

  it('switches the theme and remembers it', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Mørk' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('korista-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Mørk' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('signs out and goes to the login page', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    await user.click(screen.getByRole('button', { name: 'Logg ut' }));
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByText('login page')).toBeInTheDocument();
  });
});

describe('UserMenu: view as', () => {
  it('is not offered to members', async () => {
    const user = userEvent.setup();
    renderMenu();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    expect(screen.queryByText('Vis som')).not.toBeInTheDocument();
  });

  it('offers an admin every role up to their own, starting at their own', async () => {
    auth.realRole = 'admin';
    auth.viewRole = 'admin';
    const setViewRole = vi.fn();
    auth.setViewRole = setViewRole;
    const user = userEvent.setup();
    renderMenu();
    expect(screen.queryByRole('button', { name: /Viser appen som/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Åpne brukermeny' }));
    const group = screen.getByRole('group', { name: 'Vis som' });
    expect(group).toHaveTextContent('AdministratorRedaktørMedlem');
    expect(screen.getByRole('button', { name: 'Administrator' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Medlem' }));
    expect(setViewRole).toHaveBeenCalledWith('member');
  });

  it('shows a badge while lowered, which goes back when tapped', async () => {
    auth.realRole = 'admin';
    auth.viewRole = 'member';
    const setViewRole = vi.fn();
    auth.setViewRole = setViewRole;
    const user = userEvent.setup();
    renderMenu();
    const badge = screen.getByRole('button', {
      name: 'Viser appen som Medlem. Trykk for å gå tilbake til Administrator.',
    });
    await user.click(badge);
    expect(setViewRole).toHaveBeenCalledWith(null);
  });
});

describe('collapsible sidebar', () => {
  it('toggles with an accessible button and keeps the labels for screen readers', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <BottomNav onToggleCollapsed={onToggle} />
      </MemoryRouter>
    );
    const toggle = screen.getByRole('button', { name: 'Skjul sidemenyen' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter>
        <BottomNav collapsed onToggleCollapsed={onToggle} />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: 'Vis sidemenyen' })).toHaveAttribute('aria-expanded', 'false');
    const home = screen.getByRole('link', { name: 'Hjem' });
    expect(home).toHaveAttribute('title', 'Hjem');
  });
});
