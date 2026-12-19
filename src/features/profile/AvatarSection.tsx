import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AvatarPicture, Button, Card, ErrorMessage, Section } from '../../components';
import { initials } from '../../components/UserMenu';
import { useAuth } from '../../lib/auth';
import {
  AVATAR_INPUT_MAX_BYTES,
  copyGooglePicture,
  removeAvatar,
  resizeAvatar,
  uploadAvatar,
} from '../../lib/avatars';
import styles from './ProfilePage.module.css';

/** The member's own profile picture: upload, take the Google account's, or remove. */
export function AvatarSection() {
  const { t } = useTranslation('profile');
  const { profile, session, refreshProfile } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile) return null;
  const hasPicture = Boolean(profile.avatar_version);
  const hasGoogle = session?.user?.identities?.some((i) => i.provider === 'google') ?? false;

  async function run(action: () => Promise<void>, errorKey: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      // The new avatar_version makes every picture of the member load again
      await refreshProfile();
    } catch {
      setError(t(errorKey));
    } finally {
      setBusy(false);
    }
  }

  async function choose(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (file.size > AVATAR_INPUT_MAX_BYTES) {
      setError(t('avatar.tooLarge'));
      return;
    }
    let picture: Blob;
    try {
      picture = await resizeAvatar(file);
    } catch {
      setError(t('avatar.unreadable'));
      return;
    }
    await run(() => uploadAvatar(picture), 'avatar.uploadError');
  }

  return (
    <Section title={t('avatar.title')}>
      <Card className={styles.avatarCard}>
        <span className={styles.avatarPreview} aria-hidden="true">
          <AvatarPicture userId={profile.id} version={profile.avatar_version} fallback={initials(profile.full_name)} />
        </span>
        <div className={styles.stack}>
          <p>{t('avatar.hint')}</p>
          <div className={styles.row}>
            <Button variant="secondary" size="sm" busy={busy} onClick={() => input.current?.click()}>
              {hasPicture ? t('avatar.change') : t('avatar.upload')}
            </Button>
            {hasGoogle && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(copyGooglePicture, 'avatar.googleError')}>
                {t('avatar.google')}
              </Button>
            )}
            {hasPicture && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(removeAvatar, 'avatar.removeError')}>
                {t('avatar.remove')}
              </Button>
            )}
          </div>
          {error && <ErrorMessage message={error} />}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          aria-label={t('avatar.choose')}
          onChange={(e) => void choose(e.target.files?.[0])}
        />
      </Card>
    </Section>
  );
}
