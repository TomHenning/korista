import type { HTMLAttributes, ReactNode } from 'react';
import styles from './ui.module.css';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Inner padding (default true). Use false when the card holds a List or a table. */
  padded?: boolean;
  children: ReactNode;
}

/** A surface for grouped content: white (dark grey in dark mode), hairline border, soft shadow. */
export function Card({ padded = true, className, children, ...rest }: CardProps) {
  return (
    <div {...rest} className={[styles.card, padded && styles.cardPadded, className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
}

export interface SectionProps {
  /** Short heading above the content, e.g. "Upcoming rehearsals". */
  title: ReactNode;
  /** Optional link or small button at the right of the heading, e.g. "See all". */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A titled block of a page. Pages are a stack of Sections. */
export function Section({ title, action, children, className }: SectionProps) {
  return (
    <section className={[styles.section, className].filter(Boolean).join(' ')}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {action && <div className={styles.sectionAction}>{action}</div>}
      </div>
      {children}
    </section>
  );
}
