import { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './more.module.css';

export interface ListItemProps {
  to?: string;
  onClick?: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  start?: ReactNode;
  end?: ReactNode;
  className?: string;
}

export function ListItem({
  to,
  onClick,
  title,
  subtitle,
  start,
  end,
  className,
}: ListItemProps) {
  const rowClasses = [styles.row, className].filter(Boolean).join(' ');

  const renderRowContent = () => (
    <>
      <span className={styles.rowStart}>{start}</span>
      <span className={styles.rowBody}>
        <span className={styles.rowTitle}>{title}</span>
        {subtitle && <span className={styles.rowSubtitle}>{subtitle}</span>}
      </span>
      <span className={styles.rowEnd}>{end}</span>
    </>
  );

  if (to) {
    return (
      <li className={styles.listItem}>
        <Link to={to} className={rowClasses}>
          {renderRowContent()}
        </Link>
      </li>
    );
  }

  if (onClick) {
    return (
      <li className={styles.listItem}>
        <button type="button" className={rowClasses} onClick={onClick}>
          {renderRowContent()}
        </button>
      </li>
    );
  }

  return (
    <li className={styles.listItem}>
      <div className={rowClasses}>{renderRowContent()}</div>
    </li>
  );
}

export interface ListProps {
  children: ReactNode;
  label?: string;
}

export function List({ children, label }: ListProps) {
  return (
    <ul className={styles.list} aria-label={label}>
      {children}
    </ul>
  );
}
