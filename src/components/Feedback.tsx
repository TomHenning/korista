import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ui.module.css';
import Button from './Button';

/** Loading indicator with a visually hidden, translated label. */
export function Spinner(props: React.HTMLAttributes<HTMLDivElement>) {
  const { t } = useTranslation('common');
  return (
    <div
      {...props}
      className={styles.spinner}
      role="status"
      aria-label={t('states.loading')}
    />
  );
}

type EmptyStateProps = {
  text: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  /** Less space around the text, for a section among others, such as on the home page. */
  compact?: boolean;
};

export function EmptyState({ text, icon, action, compact = false }: EmptyStateProps) {
  return (
    <div className={compact ? `${styles.emptyState} ${styles.emptyStateCompact}` : styles.emptyState}>
      {icon && (
        <div className={styles.emptyStateIcon} aria-hidden="true">
          {icon}
        </div>
      )}
      <p>{text}</p>
      {action}
    </div>
  );
}

type ErrorMessageProps = {
  message: string;
  onRetry?: () => void;
};

export function ErrorMessage({ message, onRetry }: ErrorMessageProps) {
  const { t } = useTranslation('common');
  return (
    <div className={styles.errorMessage} role="alert">
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {t('actions.retry')}
        </Button>
      )}
    </div>
  );
}
