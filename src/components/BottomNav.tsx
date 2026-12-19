import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import styles from './more.module.css';
import { Badge } from './Badge';
import { ChoirLogo } from './ChoirLogo';

export type BottomNavProps = {
  unread?: number;
  /** Wide screens: show the sidebar as a narrow strip of icons. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
};

interface NavItemProps {
  to: string;
  end?: boolean;
  label: string;
  badge?: ReactNode;
  collapsed?: boolean;
  children: ReactNode;
}

function NavItem({ to, end, label, badge, collapsed, children }: NavItemProps) {
  return (
    <li>
      <NavLink
        to={to}
        end={end}
        title={collapsed ? label : undefined}
        className={({ isActive }) =>
          `${styles.bottomNavLink} ${isActive ? styles.bottomNavActive : ''}`
        }
      >
        <span className={styles.bottomNavIconWrap}>
          <svg
            className={styles.bottomNavIcon}
            width="24"
            height="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {children}
          </svg>
          {badge && <span className={styles.bottomNavBadge}>{badge}</span>}
        </span>
        <span className={styles.navLabel}>{label}</span>
      </NavLink>
    </li>
  );
}

export function BottomNav({ unread = 0, collapsed = false, onToggleCollapsed }: BottomNavProps) {
  const { t } = useTranslation('common');

  const unreadLabel = t('nav.unread', {
    count: unread,
    interpolation: { escapeValue: false },
  });

  return (
    <nav
      className={styles.bottomNav}
      aria-label={t('nav.main')}
    >
      {/* Shown only in the sidebar on wide screens: the full logo, or the mark when it is collapsed */}
      <Link to="/" className={styles.navBrand} tabIndex={-1} aria-hidden="true">
        {collapsed ? (
          <ChoirLogo variant="mark" alt="" className={styles.navBrandMark} />
        ) : (
          <ChoirLogo variant="full" alt="" className={styles.navBrandLogo} />
        )}
      </Link>
      <ul className={styles.bottomNavList}>
        <NavItem collapsed={collapsed} to="/" end label={t('nav.home', { defaultValue: 'Hjem' })}>
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
        </NavItem>
        <NavItem collapsed={collapsed} to="/songs" label={t('nav.songs', { defaultValue: 'Repertoar' })}>
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </NavItem>
        <NavItem collapsed={collapsed} to="/calendar" label={t('nav.calendar', { defaultValue: 'Kalender' })}>
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </NavItem>
        <NavItem
          collapsed={collapsed}
          to="/messages"
          label={t('nav.messages', { defaultValue: 'Meldinger' })}
          badge={unread > 0 ? <Badge count={unread} label={unreadLabel} /> : undefined}
        >
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" />
        </NavItem>
        <NavItem collapsed={collapsed} to="/more" label={t('nav.more', { defaultValue: 'Mer' })}>
          <circle cx="5" cy="12" r="1.5" />
          <circle cx="12" cy="12" r="1.5" />
          <circle cx="19" cy="12" r="1.5" />
        </NavItem>
      </ul>
      {onToggleCollapsed && (
        <button
          type="button"
          className={styles.collapseButton}
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          title={collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
            stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <line x1="9" y1="4" x2="9" y2="20" />
            {collapsed ? <polyline points="13 9 16 12 13 15" /> : <polyline points="16 9 13 12 16 15" />}
          </svg>
        </button>
      )}
    </nav>
  );
}
