import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button, Card, Choice, ErrorMessage, Field, Page, Pill, Section, Spinner } from '../../components';
import styles from './ProfilePage.module.css';
import { useAuth } from '../../lib/auth';
import { setLanguage } from '../../i18n';
import {
  isPushSupported,
  isIosNeedingInstall,
  getPushState,
  enablePush,
  disablePush,
  type PushState,
} from '../../lib/push';
import {
  fetchOwnProfile,
  updateOwnProfile,
  downloadMyData,
  deleteAccount,
  calendarFeedStatus,
  rotateCalendarFeed,
  revokeCalendarFeed,
} from './api';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { AvatarSection } from './AvatarSection';
import { CHOIR_NAME, DEMO_PASSWORD } from '../../config';
import type { VoicePart } from '../../types/db';
import { useVoiceParts } from '../../lib/voiceParts';

type Language = 'nb' | 'en';

interface CalendarLinks {
  webcal: string;
  google: string;
  outlook: string;
}

// Each link hands the feed URL to a calendar that then asks the member to confirm.
function calendarLinks(url: string): CalendarLinks | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    const webcal = `webcal://${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    return {
      webcal,
      google: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`,
      outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(url)}&name=${encodeURIComponent(CHOIR_NAME)}`,
    };
  } catch {
    return null;
  }
}

export default function ProfilePage() {
  const { t, i18n } = useTranslation('profile');
  const navigate = useNavigate();
  const { user, profile, session, loading, isActive, signOut, refreshProfile } = useAuth();
  const voiceParts = useVoiceParts();
  const userId = user?.id ?? null;

  const [localFullName, setLocalFullName] = useState('');
  const [localPhone, setLocalPhone] = useState('');
  const [localVoice, setLocalVoice] = useState<VoicePart | null>(null);
  const [localLoading, setLocalLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [pushState, setPushState] = useState<PushState | null>(null);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [calendarEnabled, setCalendarEnabled] = useState<boolean | null>(null);
  const [calendarUrl, setCalendarUrl] = useState<string | null>(null);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarCopyState, setCalendarCopyState] = useState<'copied' | 'error' | null>(null);

  // Fill the form from the profile. Fetch it only if the auth context has none.
  useEffect(() => {
    if (loading) return;
    if (!userId) {
      setLocalLoading(false);
      return;
    }
    if (profile) {
      setLocalFullName(profile.full_name || '');
      setLocalPhone(profile.phone || '');
      setLocalVoice(profile.voice_part);
      setLocalLoading(false);
      return;
    }
    let cancelled = false;
    fetchOwnProfile(userId)
      .then((p) => {
        if (cancelled || !p) return;
        setLocalFullName(p.full_name || '');
        setLocalPhone(p.phone || '');
        setLocalVoice(p.voice_part);
      })
      .catch(() => {
        if (!cancelled) setProfileLoadError(t('profileLoadError'));
      })
      .finally(() => {
        if (!cancelled) setLocalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loading, userId, profile, t]);

  // Read the current push state once on mount.
  useEffect(() => {
    if (!isPushSupported()) {
      setPushState('unsupported');
      return;
    }
    let cancelled = false;
    getPushState()
      .then((state) => {
        if (!cancelled) setPushState(state);
      })
      .catch(() => {
        if (!cancelled) setPushError(t('notifError'));
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  useEffect(() => {
    const accessToken = session?.access_token;
    if (!isActive || !accessToken || DEMO_PASSWORD) return;
    let cancelled = false;
    calendarFeedStatus(accessToken)
      .then((enabled) => {
        if (!cancelled) setCalendarEnabled(enabled);
      })
      .catch(() => {
        if (!cancelled) setCalendarError(t('calendarError'));
      });
    return () => {
      cancelled = true;
    };
  }, [isActive, session?.access_token, t]);

  if (loading || localLoading) {
    return <Spinner />;
  }

  if (!user || !profile || !isActive) {
    return <ErrorMessage message={profileLoadError ?? t('profileLoadError')} />;
  }

  const changed =
    localFullName !== (profile.full_name || '') ||
    localPhone !== (profile.phone || '') ||
    localVoice !== profile.voice_part;

  const handleSave = async () => {
    if (!userId) return;
    const name = localFullName.trim();
    setSaveSuccess(false);
    setSaveError(null);
    if (!name) {
      setSaveError(t('nameRequired'));
      return;
    }
    setSaving(true);
    try {
      await updateOwnProfile(userId, {
        full_name: name,
        phone: localPhone.trim() || null,
        voice_part: localVoice,
      });
      setSaveSuccess(true);
      await refreshProfile();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : t('saveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleLanguageChange = async (lng: Language) => {
    if (!userId) return;
    setSaveError(null);
    try {
      await setLanguage(lng);
      await updateOwnProfile(userId, { locale: lng });
      await refreshProfile();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : t('saveError'));
    }
  };

  const handleTogglePush = async () => {
    setPushLoading(true);
    setPushError(null);
    try {
      if (pushState === 'on') {
        await disablePush();
      } else {
        await enablePush();
      }
      setPushState(await getPushState());
    } catch {
      setPushError(t('notifError'));
    } finally {
      setPushLoading(false);
    }
  };

  const handleDownloadData = async () => {
    if (!userId) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      const data = await downloadMyData(userId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'min-data.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      setDownloadError(e instanceof Error ? e.message : t('downloadError'));
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteAccount = async () => {
    const accessToken = session?.access_token;
    if (!accessToken) {
      throw new Error(t('deleteError'));
    }
    await deleteAccount(accessToken);
    await signOut();
    navigate('/login');
  };

  const handleRotateCalendar = async () => {
    const accessToken = session?.access_token;
    if (!accessToken) return;
    setCalendarBusy(true);
    setCalendarError(null);
    setCalendarCopyState(null);
    try {
      const url = await rotateCalendarFeed(accessToken);
      setCalendarEnabled(true);
      setCalendarUrl(url);
    } catch {
      setCalendarError(t('calendarError'));
    } finally {
      setCalendarBusy(false);
    }
  };

  const handleRevokeCalendar = async () => {
    const accessToken = session?.access_token;
    if (!accessToken) return;
    setCalendarBusy(true);
    setCalendarError(null);
    setCalendarCopyState(null);
    try {
      await revokeCalendarFeed(accessToken);
      setCalendarEnabled(false);
      setCalendarUrl(null);
    } catch {
      setCalendarError(t('calendarError'));
    } finally {
      setCalendarBusy(false);
    }
  };

  const handleCopyCalendarUrl = async (url: string) => {
    setCalendarCopyState(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setCalendarCopyState('copied');
    } catch {
      setCalendarCopyState('error');
    }
  };

  const voicePartLabel = (vp: VoicePart | null) => (vp ? voiceParts.label(vp) : t('voicePartNone'));

  const roleLabel = (() => {
    switch (profile.role) {
      case 'editor':
        return t('roleEditor');
      case 'admin':
        return t('roleAdmin');
      default:
        return t('roleMember');
    }
  })();

  const subscribeLinks = calendarUrl ? calendarLinks(calendarUrl) : null;

  return (
    <Page width="narrow" title={t('profileTitle')}>
      {/* Only active members have a picture; the demo stores no files */}
      {isActive && !DEMO_PASSWORD && <AvatarSection />}
      <Section title={t('details')}>
        <Card className={styles.form}>
          <Field
            label={t('fullName')}
            value={localFullName}
            onChange={(e) => setLocalFullName(e.target.value)}
          />
          <Field
            label={t('phone')}
            type="tel"
            value={localPhone}
            onChange={(e) => setLocalPhone(e.target.value)}
          />
          <Field
            as="select"
            label={t('voicePart')}
            value={localVoice ?? ''}
            onChange={(e) => setLocalVoice((e.target.value || null) as VoicePart | null)}
          >
            {[null, ...voiceParts.parts.map((p) => p.code)].map((vp) => (
              <option key={vp ?? 'none'} value={vp ?? ''}>
                {voicePartLabel(vp)}
              </option>
            ))}
          </Field>
          <div className={styles.formFooter}>
            {saveSuccess && (
              <span role="status" className={styles.saved}>
                {t('saved')}
              </span>
            )}
            <Button onClick={handleSave} busy={saving} disabled={!changed}>
              {t('save')}
            </Button>
          </div>
          {saveError && <ErrorMessage message={saveError} />}
        </Card>
      </Section>

      <Section title={t('account')}>
        <Card>
          <dl className={styles.facts}>
            <div>
              <dt>{t('email')}</dt>
              <dd>{profile.email}</dd>
            </div>
            <div>
              <dt>{t('role')}</dt>
              <dd>
                <Pill tone={profile.role === 'member' ? 'neutral' : 'brand'}>{roleLabel}</Pill>
              </dd>
            </div>
          </dl>
        </Card>
      </Section>

      <Section title={t('language')}>
        <Choice
          label={t('language')}
          value={i18n.language === 'en' ? 'en' : 'nb'}
          onChange={(lng) => void handleLanguageChange(lng)}
          options={[
            { value: 'nb', label: t('languageNb') },
            { value: 'en', label: t('languageEn') },
          ]}
        />
      </Section>

      <Section title={t('notifications')}>
        <Card className={styles.stack}>
          {pushState === null && !pushError && <p>{t('notifChecking')}</p>}
          {pushState === 'unsupported' && <p>{t('notifUnsupported')}</p>}
          {pushState === 'unavailable' && <p>{t('notifUnavailable')}</p>}
          {pushState === 'denied' && <p>{t('notifBlocked')}</p>}
          {pushState === 'needs-install' && <p>{t('iosHint')}</p>}
          {(pushState === 'on' || pushState === 'off') && (
            <>
              <p>{pushState === 'on' ? t('notifOn') : t('notifOff')}</p>
              {pushState === 'on' && isIosNeedingInstall() && <p className={styles.hint}>{t('iosHint')}</p>}
              <div>
                <Button variant="secondary" size="sm" onClick={handleTogglePush} busy={pushLoading}>
                  {pushState === 'on' ? t('notifDisable') : t('notifEnable')}
                </Button>
              </div>
            </>
          )}
          {pushError && <ErrorMessage message={pushError} />}
        </Card>
      </Section>

      {!DEMO_PASSWORD && (
        <Section title={t('calendarTitle')}>
          <Card className={styles.stack}>
            <p>{t('calendarText')}</p>
            {calendarEnabled === null && !calendarError && <p>{t('calendarChecking')}</p>}
            {calendarEnabled === false && (
              <div>
                <Button variant="secondary" size="sm" onClick={() => void handleRotateCalendar()} busy={calendarBusy}>
                  {t('calendarCreate')}
                </Button>
              </div>
            )}
            {calendarEnabled === true && (
              <>
                <p>{t('calendarEnabled')}</p>
                {calendarUrl ? (
                  <>
                    {subscribeLinks && (
                      <div className={styles.row}>
                        <a className={styles.calendarSubscribe} href={subscribeLinks.webcal}>
                          {t('calendarSubscribe')}
                        </a>
                        <a
                          className={styles.calendarSubscribe}
                          href={subscribeLinks.google}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t('calendarSubscribeGoogle')}
                        </a>
                        <a
                          className={styles.calendarSubscribe}
                          href={subscribeLinks.outlook}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t('calendarSubscribeOutlook')}
                        </a>
                      </div>
                    )}
                    <div className={styles.calendarLinkRow}>
                      <Field label={t('calendarUrl')} value={calendarUrl} readOnly />
                      <Button
                        variant="secondary"
                        onClick={() => void handleCopyCalendarUrl(calendarUrl)}
                      >
                        {t('calendarCopyLink')}
                      </Button>
                    </div>
                    {calendarCopyState && (
                      <p
                        role="status"
                        aria-live="polite"
                        className={
                          calendarCopyState === 'copied'
                            ? styles.calendarCopied
                            : styles.calendarCopyError
                        }
                      >
                        {t(calendarCopyState === 'copied' ? 'calendarCopied' : 'calendarCopyError')}
                      </p>
                    )}
                  </>
                ) : (
                  <p className={styles.hint}>{t('calendarUrlHidden')}</p>
                )}
                <p>{t('calendarInstructions')}</p>
                <div className={styles.row}>
                  <Button variant="secondary" size="sm" onClick={() => void handleRotateCalendar()} busy={calendarBusy}>
                    {t('calendarRotate')}
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => void handleRevokeCalendar()} busy={calendarBusy}>
                    {t('calendarRevoke')}
                  </Button>
                </div>
              </>
            )}
            {calendarError && <ErrorMessage message={calendarError} />}
          </Card>
        </Section>
      )}

      <Section title={t('myData')}>
        <Card className={styles.stack}>
          <p>{t('myDataText')}</p>
          <div className={styles.row}>
            <Button variant="secondary" size="sm" onClick={handleDownloadData} busy={downloading}>
              {t('downloadData')}
            </Button>
            <Button variant="danger" size="sm" onClick={() => setDeleteDialogOpen(true)}>
              {t('deleteAccount')}
            </Button>
          </div>
          {downloadError && <ErrorMessage message={downloadError} />}
        </Card>
      </Section>

      <DeleteAccountDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirmed={handleDeleteAccount}
      />
    </Page>
  );
}
