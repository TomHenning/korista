import { ReactNode, useContext, useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import styles from './ui.module.css';
import { CHOIR_NAME } from '../config';
import { ChoirLogo } from './ChoirLogo';
import { HeaderEndContext } from './ShellContext';

/**
 * Content width: `narrow` for forms (login, profile, edit pages), `normal`
 * (default) for single-column lists and text, `wide` for tables.
 */
export type PageWidth = 'narrow' | 'normal' | 'wide';

type PageProps = {
  title: string;
  width?: PageWidth;
  /** Content fills the height (a chat with the composer at the bottom). */
  fill?: boolean;
  backTo?: string;
  actions?: ReactNode;
  children: ReactNode;
};

export default function Page({ title, width = 'normal', fill = false, backTo, actions, children }: PageProps) {
  const { t } = useTranslation('common');
  const headerEnd = useContext(HeaderEndContext);

  useEffect(() => {
    document.title = title === CHOIR_NAME ? CHOIR_NAME : `${title} · ${CHOIR_NAME}`;
  }, [title]);

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeaderLeft}>
          <Link to="/" aria-label={CHOIR_NAME} className={styles.pageMarkLink}>
            <ChoirLogo variant="mark" alt="" className={styles.pageMark} />
          </Link>
          {backTo && (
            <Link to={backTo} className={styles.backLink}>
              {t('actions.back')}
            </Link>
          )}
          <h1 className={styles.pageTitle}>{title}</h1>
        </div>
        {(actions || headerEnd) && (
          <div className={styles.headerRight}>
            {actions && <div className={styles.actions}>{actions}</div>}
            {headerEnd}
          </div>
        )}
      </header>
      <main className={styles.main}>
        <div
          className={[styles.content, styles[`content_${width}`], fill && styles.content_fill].filter(Boolean).join(' ')}
          data-width={width}
        >
          {children}
        </div>
      </main>
    </div>
  );
}
