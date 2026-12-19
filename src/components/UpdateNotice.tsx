import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Icon } from './Icon';
import styles from './UpdateNotice.module.css';

const HOUR_MS = 60 * 60 * 1000;
// How long to wait for the new version to take over and reload the page by itself.
export const RELOAD_FALLBACK_MS = 4000;

/** A full page load, which always gets the newest version that is active. Replaced in tests. */
export const page = { reload: () => window.location.reload() };

/** A small notice when a new version of the app has been downloaded. */
export function UpdateNotice() {
  const { t } = useTranslation();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    // An app left open for days would otherwise rarely look for a new version
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => void registration.update(), HOUR_MS);
    },
  });

  const [updating, setUpdating] = useState(false);

  if (!needRefresh) return null;

  // The new version reloads the page once it takes over. It does not when nothing is waiting
  // any more (another tab or window already updated) or when this page was opened without the
  // old version in charge (a hard reload): then a plain reload is what gets the new version.
  async function refresh() {
    setUpdating(true);
    setTimeout(page.reload, RELOAD_FALLBACK_MS);
    await updateServiceWorker(true);
  }

  return (
    <div className={styles.notice} role="status">
      <span className={styles.text}>{t('update.available')}</span>
      <button
        type="button"
        className={styles.refresh}
        aria-label={t('update.refresh')}
        aria-busy={updating}
        disabled={updating}
        onClick={() => void refresh()}
      >
        <Icon>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <path d="M21 3v6h-6" />
        </Icon>
      </button>
      <button type="button" className={styles.dismiss} aria-label={t('update.later')} onClick={() => setNeedRefresh(false)}>
        <Icon>
          <path d="M6 6l12 12M18 6 6 18" />
        </Icon>
      </button>
    </div>
  );
}
