import { useTranslation } from 'react-i18next';
import Page from './Page';
import { EmptyState } from './Feedback';

export function ComingSoon() {
  const { t } = useTranslation('common');
  const title = t('comingSoon');
  return (
    <Page title={title}>
      <EmptyState text={title} />
    </Page>
  );
}
