import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAuth } from '../../lib/auth';
import { isStandalone } from '../../lib/install';
import { Button, List, ListItem, Page, Section, PoweredBy } from '../../components';
import styles from './MorePage.module.css';

export default function MorePage() {
  const { t } = useTranslation('profile');
  const { isAdmin, signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  return (
    <Page title={t('moreTitle')}>
      <List>
        <ListItem to="/profile" title={t('profile')} />
        {!isStandalone() && <ListItem to="/install" title={t('install')} />}
        <ListItem to="/polls" title={t('polls')} />
      </List>

      {isAdmin && (
        <Section title={t('adminHeading')}>
          <List>
            <ListItem to="/admin/members" title={t('members')} />
            <ListItem to="/admin/codes" title={t('inviteCodes')} />
            <ListItem to="/admin/groups" title={t('groups')} />
            <ListItem to="/admin/voices" title={t('voiceParts')} />
          </List>
        </Section>
      )}

      <Button variant="secondary" block onClick={handleLogout}>
        {t('logout')}
      </Button>

      <p className={styles.version}>
        <span>{t('appVersion')}</span> <span>{import.meta.env.VITE_APP_VERSION}</span>
      </p>
      <PoweredBy />
    </Page>
  );
}
