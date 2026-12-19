import { useTranslation } from 'react-i18next';
import styles from './PoweredBy.module.css';

/** Korista's source code. Fixed on purpose: a deploy cannot point the credit elsewhere. */
export const KORISTA_SOURCE_URL = 'https://github.com/TomHenning/korista';

/** A quiet "Drevet av Korista" line linking to Korista's source code. */
export function PoweredBy() {
  const { t } = useTranslation('common');
  return (
    <p className={styles.poweredBy}>
      {t('poweredBy')}{' '}
      <a href={KORISTA_SOURCE_URL} target="_blank" rel="noopener noreferrer">
        Korista
      </a>
    </p>
  );
}
