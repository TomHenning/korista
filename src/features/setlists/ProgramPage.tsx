import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, ErrorMessage, Page, Spinner } from '../../components';
import { fetchSetlist, type SetlistDetail } from './api';
import { groupByHeading } from './logic';
import { useWakeLock } from './useWakeLock';
import styles from './ProgramPage.module.css';

/** The programme in large type for the stage or a music stand, and for printing. */
export default function ProgramPage() {
  const { t } = useTranslation('setlists');
  const { id } = useParams<{ id: string }>();
  const [setlist, setSetlist] = useState<SetlistDetail | null>(null);
  const [error, setError] = useState(false);
  const wake = useWakeLock();

  const load = useCallback(() => {
    if (!id) return;
    setError(false);
    fetchSetlist(id)
      .then(setSetlist)
      .catch(() => setError(true));
  }, [id]);

  useEffect(load, [load]);

  const backTo = `/setlists/${id}`;

  if (error) {
    return (
      <Page title={t('programView')} backTo={backTo}>
        <ErrorMessage message={t('loadError')} onRetry={load} />
      </Page>
    );
  }

  if (!setlist) {
    return (
      <Page title={t('programView')} backTo={backTo}>
        <Spinner />
      </Page>
    );
  }

  const parts = groupByHeading(setlist.items);

  return (
    <Page title={setlist.name} backTo={backTo} width="narrow">
      <div className={styles.toolbar} data-print="hide">
        {wake.supported && (
          <label className={styles.switch}>
            <input type="checkbox" checked={wake.on} onChange={(e) => wake.setOn(e.target.checked)} />
            {t('keepScreenOn')}
          </label>
        )}
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          {t('print')}
        </Button>
      </div>

      <h2 className={styles.printTitle}>{setlist.name}</h2>

      <div className={styles.program}>
        {parts.map((part, p) => (
          <section key={p}>
            {part.heading && <h3 className={styles.heading}>{part.heading}</h3>}
            <ol className={styles.list}>
              {part.rows.map(({ item, number }, i) =>
                item.kind === 'song' ? (
                  <li key={i} className={styles.song}>
                    <span className={styles.number}>{number}</span>
                    <span className={styles.body}>
                      <span className={styles.title}>{item.title ?? t('unknownSong')}</span>
                      {item.note && <span className={styles.note}>{item.note}</span>}
                    </span>
                  </li>
                ) : item.kind === 'external' ? (
                  <li key={i} className={styles.song}>
                    <span className={styles.number} aria-hidden="true">–</span>
                    <span className={styles.body}>
                      <span className={styles.title}>{item.title}</span>
                      {item.note && <span className={styles.note}>{item.note}</span>}
                    </span>
                  </li>
                ) : (
                  <li key={i} className={styles.break}>
                    {item.title || t('break')}
                  </li>
                )
              )}
            </ol>
          </section>
        ))}
      </div>
    </Page>
  );
}
