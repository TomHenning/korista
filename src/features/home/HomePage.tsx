import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { Page } from '../../components';
import { CHOIR_NAME } from '../../config';
import { formatDate, formatWeekday } from '../../lib/format';
import styles from './HomePage.module.css';
import {
  PendingSection,
  PollsSection,
  PracticeListSection,
  UpcomingSection,
} from './HomeSections';

export default function HomePage() {
  const { t } = useTranslation('home');
  const { user, profile, isActive, isAdmin } = useAuth();

  const today = new Date();
  const firstName = profile ? profile.full_name.trim().split(/\s+/)[0] : '';

  return (
    <Page title={t('greeting', { name: firstName })}>
      {/* The choir's full name lives here, not in the navigation */}
      <p className={styles.intro}>
        <span className={styles.choirName}>{CHOIR_NAME}</span>
        <span className={styles.today}>
          {formatWeekday(today)} {formatDate(today)}
        </span>
      </p>
      {isActive && user && (
        <>
          {isAdmin && <PendingSection />}
          <UpcomingSection userId={user.id} />
          <PollsSection userId={user.id} />
          <PracticeListSection />
        </>
      )}
    </Page>
  );
}
