import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../lib/auth';
import { DEMO_PASSWORD, TURNSTILE_SITE_KEY } from '../../config';
import { LOGIN_PROVIDERS, signInToDemo, signInWithProvider, signInWithMagicLink } from './api';
import { DEMO_ACCOUNTS } from './demoAccounts';
import { Button, CenterCard, ErrorMessage, Field, PoweredBy, Spinner } from '../../components';
import styles from './LoginPage.module.css';
import { safeNext } from './next';
import { readInviteCode } from './pendingInvite';
import { ProviderIcon } from './ProviderIcon';
import { LanguageSwitch } from './LanguageSwitch';
import { Turnstile } from './Turnstile';

export default function LoginPage() {
  const { t } = useTranslation('auth');
  const { session, profile, loading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [magicLinkError, setMagicLinkError] = useState('');
  const [magicLinkSuccess, setMagicLinkSuccess] = useState('');
  const [providerErrors, setProviderErrors] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaRound, setCaptchaRound] = useState(0);

  // Redirect logic
  useEffect(() => {
    if (loading) return;

    if (session && profile) {
      if (profile.status === 'active') {
        const next = safeNext(searchParams.get('next') ?? location.state?.from?.pathname);
        navigate(next, { replace: true });
      } else {
        navigate('/join', { replace: true });
      }
    }
  }, [loading, session, profile, searchParams, location.state, navigate]);

  const handleProviderLogin = async (providerId: string) => {
    setBusyProvider(providerId);
    setProviderErrors((prev) => ({ ...prev, [providerId]: '' }));
    try {
      await signInWithProvider(providerId as 'google' | 'azure');
    } catch {
      setProviderErrors((prev) => ({ ...prev, [providerId]: t('loginError') }));
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDemoLogin = async (role: string, demoEmail: string) => {
    setBusyProvider(role);
    setProviderErrors((prev) => ({ ...prev, demo: '' }));
    try {
      await signInToDemo(demoEmail, captchaToken);
    } catch {
      setProviderErrors((prev) => ({ ...prev, demo: t('loginError') }));
      // The token is spent; a new widget gives a new one.
      setCaptchaToken(null);
      setCaptchaRound((n) => n + 1);
    } finally {
      setBusyProvider(null);
    }
  };

  const handleMagicLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError('');
    setMagicLinkError('');
    setMagicLinkSuccess('');

    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError(t('emailRequired'));
      return;
    }

    try {
      await signInWithMagicLink(trimmed);
      setMagicLinkSuccess(t('linkSent', { email: trimmed }));
    } catch {
      setMagicLinkError(t('loginError'));
    }
  };

  if (loading) {
    return (
      <CenterCard>
        <Spinner />
      </CenterCard>
    );
  }

  // The demo signs in only with its shared accounts: a real login there would stop its reset.
  if (DEMO_PASSWORD) {
    return (
      <CenterCard subtitle={t('demo.title')}>
        <p className={styles.text}>{t('demo.text')}</p>
        {TURNSTILE_SITE_KEY && <Turnstile key={captchaRound} siteKey={TURNSTILE_SITE_KEY} onToken={setCaptchaToken} />}
        <div className={styles.providers}>
          {DEMO_ACCOUNTS.map(({ role, email }) => (
            <Button
              key={role}
              variant={role === 'member' ? 'primary' : 'secondary'}
              block
              busy={busyProvider === role}
              disabled={TURNSTILE_SITE_KEY !== null && captchaToken === null}
              onClick={() => handleDemoLogin(role, email)}
            >
              {t(`demo.as.${role}`)}
            </Button>
          ))}
        </div>
        {providerErrors.demo && <ErrorMessage message={providerErrors.demo} />}
        <div className={styles.poweredBy}>
          <PoweredBy />
          <LanguageSwitch />
        </div>
      </CenterCard>
    );
  }

  return (
    <CenterCard subtitle={readInviteCode() ? t('invitedLogin') : t('welcome')}>
      <div className={styles.providers}>
        {LOGIN_PROVIDERS.map(({ id, labelKey }) => (
          <Button
            key={id}
            variant="secondary"
            block
            busy={busyProvider === id}
            onClick={() => handleProviderLogin(id)}
          >
            {busyProvider !== id && <ProviderIcon provider={id} />}
            {t('loginWith', { provider: t(labelKey) })}
          </Button>
        ))}
      </div>

      {Object.entries(providerErrors).map(([id, msg]) =>
        msg ? <ErrorMessage key={id} message={msg} /> : null
      )}

      <div className={styles.divider}>
        <span>{t('divider')}</span>
      </div>

      <form onSubmit={handleMagicLinkSubmit} className={styles.form}>
        <Field
          label={t('emailLabel')}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
        />
        <Button type="submit" block>
          {t('sendLink')}
        </Button>
      </form>

      {magicLinkError && <ErrorMessage message={magicLinkError} />}
      {magicLinkSuccess && (
        <p role="status" className={styles.success}>
          {magicLinkSuccess}
        </p>
      )}

      <div className={styles.poweredBy}>
        <PoweredBy />
        <LanguageSwitch />
      </div>
    </CenterCard>
  );
}
