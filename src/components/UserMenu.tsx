import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { setThemePref, useThemePref, type ThemePref } from '../lib/theme';
import { viewableRoles } from '../lib/viewAs';
import type { Role } from '../types/db';
import { Choice } from './Choice';
import { AvatarPicture } from './AvatarPicture';
import styles from './UserMenu.module.css';

/** "Kari Nordmann" -> "KN"; one name -> its first letter; nothing -> "?". */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

/** Round button with the user's initials; opens a small menu with profile, theme and sign out. */
export function UserMenu() {
  const { t } = useTranslation('common');
  const { profile, signOut, realRole, viewRole, setViewRole } = useAuth();
  const navigate = useNavigate();
  const theme = useThemePref();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleLogout = async () => {
    setOpen(false);
    await signOut();
    navigate('/login');
  };

  const name = profile?.full_name ?? '';
  const roleLabel = (role: Role) => t(`roles.${role}`);
  // Only editors and admins have something to lower
  const canViewAs = !!realRole && realRole !== 'member' && !!setViewRole;
  const lowered = canViewAs && viewRole !== realRole;

  return (
    <div className={styles.root} ref={rootRef}>
      {lowered && viewRole && realRole && (
        <button
          type="button"
          className={styles.viewAsBadge}
          onClick={() => setViewRole(null)}
          aria-label={t('userMenu.viewAsActive', { role: roleLabel(viewRole), real: roleLabel(realRole) })}
          title={t('userMenu.viewAsActive', { role: roleLabel(viewRole), real: roleLabel(realRole) })}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
            stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span>{roleLabel(viewRole)}</span>
        </button>
      )}
      <button
        ref={buttonRef}
        type="button"
        className={[styles.avatar, lowered && styles.avatarLowered].filter(Boolean).join(' ')}
        aria-label={t('userMenu.open')}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true" className={styles.avatarInner}>
          <AvatarPicture userId={profile?.id} version={profile?.avatar_version} fallback={initials(name)} />
        </span>
      </button>
      {open && (
        <div id={panelId} className={styles.panel}>
          <div className={styles.who}>
            <span className={styles.name}>{name}</span>
            {profile?.email && <span className={styles.email}>{profile.email}</span>}
          </div>
          <Link to="/profile" className={styles.item} onClick={() => setOpen(false)}>
            {t('userMenu.profile')}
          </Link>
          <div className={styles.group}>
            <span className={styles.groupLabel}>{t('userMenu.theme')}</span>
            <Choice<ThemePref>
              label={t('userMenu.theme')}
              value={theme}
              onChange={setThemePref}
              options={[
                { value: 'system', label: t('userMenu.themeSystem') },
                { value: 'light', label: t('userMenu.themeLight') },
                { value: 'dark', label: t('userMenu.themeDark') },
              ]}
            />
          </div>
          {canViewAs && realRole && (
            <div className={[styles.group, styles.groupNext].join(' ')}>
              <span className={styles.groupLabel}>{t('userMenu.viewAs')}</span>
              <Choice<Role>
                label={t('userMenu.viewAs')}
                value={viewRole}
                onChange={(role) => setViewRole(role)}
                options={viewableRoles(realRole).map((role) => ({ value: role, label: roleLabel(role) }))}
              />
            </div>
          )}
          <button type="button" className={styles.item} onClick={() => void handleLogout()}>
            {t('userMenu.logout')}
          </button>
        </div>
      )}
    </div>
  );
}
