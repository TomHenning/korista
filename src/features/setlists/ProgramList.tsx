import { useTranslation } from 'react-i18next';
import { List, ListItem, Pill } from '../../components';
import type { ProgramItem } from './api';
import { groupByHeading } from './logic';
import styles from './ProgramList.module.css';

/**
 * A setlist in programme order: headings split it into parts, songs are numbered
 * through the whole list (breaks, headings and contributions take no number), and each song
 * opens its song page.
 */
export default function ProgramList({ items }: { items: ProgramItem[] }) {
  const { t } = useTranslation('setlists');
  const parts = groupByHeading(items);

  return (
    <div className={styles.program}>
      {parts.map((part, p) => (
        <section key={p} className={styles.part}>
          {part.heading && <h3 className={styles.heading}>{part.heading}</h3>}
          {part.rows.length > 0 && (
            <List>
              {part.rows.map(({ item, number }, i) =>
                item.kind === 'song' ? (
                  <ListItem
                    key={i}
                    to={`/songs/${item.songId}`}
                    title={item.title ?? t('unknownSong')}
                    subtitle={[item.composer, item.note].filter(Boolean).join(' · ') || undefined}
                    start={<span className={styles.number}>{number}</span>}
                    end={item.hasScore ? <Pill tone="neutral">{t('hasScore')}</Pill> : undefined}
                  />
                ) : item.kind === 'external' ? (
                  <ListItem
                    key={i}
                    title={item.title ?? ''}
                    subtitle={item.note ?? undefined}
                    start={<span className={styles.number} aria-hidden="true">–</span>}
                    end={<Pill tone="neutral">{t('kind.external')}</Pill>}
                  />
                ) : (
                  <ListItem
                    key={i}
                    className={styles.break}
                    title={item.title || t('break')}
                    start={<span className={styles.number} aria-hidden="true">–</span>}
                    end={<Pill tone="warning">{t('break')}</Pill>}
                  />
                )
              )}
            </List>
          )}
        </section>
      ))}
    </div>
  );
}
