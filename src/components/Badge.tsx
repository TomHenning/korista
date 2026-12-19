import styles from './more.module.css';

export interface BadgeProps {
  count?: number;
  dot?: boolean;
  label?: string;
}

export function Badge({ count, dot, label }: BadgeProps) {
  if (dot) {
    return (
      <span
        className={styles.badgeDot}
        aria-label={label}
        role={label ? 'img' : undefined}
        aria-hidden={label ? undefined : true}
      />
    );
  }

  if (count === undefined || count <= 0) {
    return null;
  }

  const displayCount = count > 99 ? '99+' : String(count);

  return (
    <span className={styles.badgeCount} aria-label={label}>
      {displayCount}
    </span>
  );
}
