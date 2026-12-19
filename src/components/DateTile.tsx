import { formatDayParts } from '../lib/format';
import styles from './DateTile.module.css';

/** Calendar-style date block (month above, day number below) for the start of event rows. */
export function DateTile({ date, highlight = false }: { date: string; highlight?: boolean }) {
  const { day, month } = formatDayParts(date);
  return (
    <span className={[styles.tile, highlight && styles.highlight].filter(Boolean).join(' ')} aria-hidden="true">
      <span className={styles.month}>{month.replace('.', '')}</span>
      <span className={styles.day}>{day}</span>
    </span>
  );
}
