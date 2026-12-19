import { ReactNode, useEffect } from 'react';
import { CHOIR_NAME } from '../config';
import { ChoirLogo } from './ChoirLogo';
import styles from './CenterCard.module.css';

/**
 * Full-screen centred card for pages outside the app shell (login, join).
 * Shows the choir's full logo and name once, so the page needs no other header.
 */
export function CenterCard({ subtitle, children }: { subtitle?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = CHOIR_NAME;
  }, []);

  return (
    <main className={styles.screen}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <ChoirLogo variant="full" alt="" className={styles.logo} />
          <h1 className={styles.title}>{CHOIR_NAME}</h1>
          {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}
