import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Page } from '../../components';
import { isIos, isStandalone, useInstallPrompt } from '../../lib/install';
import styles from './InstallPage.module.css';

export default function InstallPage() {
  const { t } = useTranslation('install');
  const { canPrompt, prompt } = useInstallPrompt();

  let content: ReactNode;
  if (isStandalone()) {
    content = <p className={styles.text}>{t('installed')}</p>;
  } else if (canPrompt) {
    content = (
      <>
        <p className={styles.text}>{t('intro')}</p>
        <Button block onClick={() => void prompt()}>
          {t('button')}
        </Button>
      </>
    );
  } else if (isIos()) {
    content = (
      <>
        <p className={styles.text}>{t('intro')}</p>
        <ol className={styles.steps}>
          <li>{t('ios.step1')}</li>
          <li>{t('ios.step2')}</li>
          <li>{t('ios.step3')}</li>
        </ol>
        <p className={styles.text}>{t('ios.push')}</p>
      </>
    );
  } else {
    content = (
      <>
        <p className={styles.text}>{t('intro')}</p>
        <ol className={styles.steps}>
          <li>{t('other.step1')}</li>
          <li>{t('other.step2')}</li>
        </ol>
      </>
    );
  }

  return (
    <Page title={t('title')} backTo="/more">
      <Card>{content}</Card>
    </Page>
  );
}
