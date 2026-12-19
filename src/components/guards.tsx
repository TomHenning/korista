import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../lib/auth';
import { Spinner, EmptyState, ErrorMessage } from './Feedback';
import { useTranslation } from 'react-i18next';
import Page from './Page';

export function RequireActive({ children }: { children?: React.ReactNode }) {
  const { session, loading, profile, refreshProfile } = useAuth();
  const location = useLocation();
  const { t } = useTranslation('common');

  if (loading) {
    return <Spinner />;
  }

  if (!session) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Logged in, but the profile did not load: never let the user into the app without one.
  if (!profile) {
    return (
      <Page title={t('profileLoadError')}>
        <ErrorMessage message={t('profileLoadError')} onRetry={() => void refreshProfile()} />
      </Page>
    );
  }

  // Only active members get in; pending and inactive members go to the join page.
  if (profile.status !== 'active') {
    return <Navigate to="/join" replace />;
  }

  return <>{children ?? <Outlet />}</>;
}

export function RequireRole({
  role,
  children,
}: {
  role: 'editor' | 'admin';
  children?: React.ReactNode;
}) {
  // isEditor/isAdmin follow "Vis som", so a lowered admin sees what a member sees.
  const { loading, isEditor, isAdmin } = useAuth();
  const { t } = useTranslation('common');

  if (loading) {
    return <Spinner />;
  }

  const isAllowed = role === 'admin' ? isAdmin : isEditor;

  if (isAllowed) {
    return <>{children ?? <Outlet />}</>;
  }

  const message = t('noAccess');
  return (
    <Page title={message}>
      <EmptyState text={message} />
    </Page>
  );
}

export function RequireEditor({ children }: { children?: React.ReactNode }) {
  return <RequireRole role="editor">{children}</RequireRole>;
}
