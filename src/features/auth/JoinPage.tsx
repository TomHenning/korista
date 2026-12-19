import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { joinWithCode, requestApproval } from './api';
import { Button, CenterCard, ErrorMessage, Field, Spinner } from '../../components';
import { forgetInviteCode, normaliseCode, readInviteCode, rememberInviteCode } from './pendingInvite';
import styles from './LoginPage.module.css';

export default function JoinPage() {
  const { t } = useTranslation('auth');
  const { session, profile, loading, signOut, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // An invite link carries the code; keep it until it is used (see pendingInvite.ts).
  const linkCode = searchParams.get('code');
  if (linkCode) rememberInviteCode(linkCode);
  const [code, setCode] = useState(() => readInviteCode() ?? '');
  const prefilled = code !== '' && code === readInviteCode();

  const [codeError, setCodeError] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      // Not signed in: sign in first, then come back here with the code remembered.
      navigate('/login?next=/join', { replace: true });
      return;
    }
    if (profile?.status === 'active') {
      forgetInviteCode();
      navigate('/', { replace: true });
    }
    // pending and inactive stay on this page
  }, [loading, session, profile, navigate]);

  const email = session?.user?.email ?? profile?.email ?? '';

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError('');

    const normalised = normaliseCode(code);
    if (!normalised) {
      setCodeError(t('join.codeRequired'));
      return;
    }

    setCodeBusy(true);
    try {
      await joinWithCode(normalised);
      forgetInviteCode();
      await refreshProfile();
      navigate('/', { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'join_failed';
      setCodeError(message === 'invalid_code' ? t('join.invalidCode') : t('join.genericError'));
    } finally {
      setCodeBusy(false);
    }
  };

  const handleRequestApproval = async () => {
    setRequestError('');
    try {
      await requestApproval();
      await refreshProfile();
      setRequested(true);
    } catch {
      setRequestError(t('join.genericError'));
    }
  };

  const handleRetry = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  if (loading || !session) {
    return (
      <CenterCard>
        <Spinner />
      </CenterCard>
    );
  }

  if (!profile) {
    // Signed in, but the profile could not be loaded: never wait forever.
    return (
      <CenterCard subtitle={t('join.title')}>
        <ErrorMessage message={t('join.profileError')} />
        <div className={styles.form}>
          <Button block busy={retrying} onClick={() => void handleRetry()}>
            {t('join.retry')}
          </Button>
          <Button block variant="ghost" onClick={() => void signOut()}>
            {t('signOut')}
          </Button>
        </div>
      </CenterCard>
    );
  }

  if (profile.status === 'inactive') {
    return (
      <CenterCard subtitle={t('join.title')}>
        <p className={styles.text}>{t('join.inactive')}</p>
        <Button block variant="secondary" onClick={() => void signOut()}>
          {t('signOut')}
        </Button>
      </CenterCard>
    );
  }

  // profile.status === 'pending'
  const showWaiting = profile.approval_requested_at || requested;

  return (
    <CenterCard subtitle={t('join.title')}>
      <p className={styles.text}>{t('join.loggedInAs', { email })}</p>

      {showWaiting ? (
        <div className={styles.waiting}>
          <h2>{t('join.waiting')}</h2>
          <p>{t('join.waitingText')}</p>
        </div>
      ) : (
        <>
          <form onSubmit={handleCodeSubmit} className={styles.form}>
            <Field
              label={t('join.codeLabel')}
              type="text"
              autoCapitalize="characters"
              spellCheck={false}
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              error={codeError}
            />
            {prefilled && !codeError && (
              <p role="status" className={styles.hint}>
                {t('join.invited')}
              </p>
            )}
            <Button type="submit" block busy={codeBusy}>
              {t('join.submitCode')}
            </Button>
          </form>

          {codeError && <ErrorMessage message={codeError} />}

          <div className={styles.divider}>
            <span>{t('join.or')}</span>
          </div>

          <Button block variant="secondary" onClick={() => void handleRequestApproval()}>
            {t('join.requestApproval')}
          </Button>

          {requestError && <ErrorMessage message={requestError} />}
        </>
      )}

      <div className={styles.footer}>
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          {t('signOut')}
        </Button>
      </div>
    </CenterCard>
  );
}
