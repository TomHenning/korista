import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './ChipNav.module.css';

export type ChipNavItem = {
  id: string;
  label: string;
  to: string;
  /** Shown after the label, such as an unread Badge. */
  extra?: ReactNode;
};

interface ChipNavProps {
  /** Names the row for screen readers. */
  label: string;
  items: ChipNavItem[];
  activeId: string | undefined;
}

/**
 * A row of links shaped as chips that scrolls sideways on a phone. The chosen chip is
 * given by activeId rather than by matching the URL, so chips can differ only in the
 * query string (?list=…). Links replace the history entry: switching chips is not a
 * step the back button should undo.
 */
export function ChipNav({ label, items, activeId }: ChipNavProps) {
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Keep the chosen chip in view when the row scrolls sideways.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return (
    <nav className={styles.tabs} aria-label={label}>
      <ul className={styles.list}>
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <li key={item.id}>
              <Link
                to={item.to}
                replace
                ref={active ? activeRef : undefined}
                aria-current={active ? 'page' : undefined}
                className={[styles.tab, active && styles.active].filter(Boolean).join(' ')}
              >
                {item.label}
                {item.extra}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
