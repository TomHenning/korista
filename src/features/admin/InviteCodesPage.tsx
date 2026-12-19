import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Page,
  Section,
  Card,
  Button,
  Field,
  Pill,
  ErrorMessage,
  Spinner,
  EmptyState,
} from '../../components';
import styles from './admin.module.css';
import type { InviteCode, VoicePart, Role } from '../../types/db';
import { useVoiceParts } from '../../lib/voiceParts';
import {
  listInviteCodes,
  createInviteCode,
  deleteInviteCode,
} from './api';
import { generateInviteCode, INVITE_CODE_ALPHABET } from './inviteCode';

export default function InviteCodesPage() {
  const { t } = useTranslation('admin');
  const [codes, setCodes] = useState<InviteCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Form state
  const [code, setCode] = useState(() => generateInviteCode());
  const voiceParts = useVoiceParts();
  const [voicePart, setVoicePart] = useState<VoicePart | null>(null);
  const [role, setRole] = useState<Role>('member');
  const [expiresInDays, setExpiresInDays] = useState('');
  const [maxUses, setMaxUses] = useState('');

  const loadCodes = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listInviteCodes();
      setCodes(data);
    } catch (e) {
      const message = e instanceof Error ? e.message : t('loadError');
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCodes();
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await deleteInviteCode(id);
      loadCodes();
    } catch (e) {
      const message = e instanceof Error ? e.message : t('loadError');
      setError(message);
    }
  };

  const handleCopyCode = async (codeText: string) => {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(codeText);
      setCopiedCode(codeText);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  };

  const handleCopyLink = async (codeText: string) => {
    const link = `${window.location.origin}/join?code=${codeText}`;
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(link);
      setCopiedCode(link);
      setTimeout(() => setCopiedCode(null), 2000);
    }
  };

  const handleGenerateCode = () => {
    setCode(generateInviteCode());
  };

  const validateCode = (c: string): boolean => {
    if (c.length < 8) return false;
    return /^[A-Z0-9]+$/.test(c);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateCode(code)) {
      setError(t('codeFormatError'));
      return;
    }

    const expiresAt = expiresInDays.trim() ? new Date(Date.now() + parseInt(expiresInDays, 10) * 24 * 60 * 60 * 1000).toISOString() : null;
    const maxUsesNum = maxUses.trim() ? parseInt(maxUses, 10) : null;

    try {
      await createInviteCode({
        code,
        voice_part: voicePart,
        role,
        expires_at: expiresAt,
        max_uses: maxUsesNum,
      });
      setCode(generateInviteCode());
      setVoicePart(null);
      setRole('member');
      setExpiresInDays('');
      setMaxUses('');
      loadCodes();
    } catch (e) {
      const message = e instanceof Error ? e.message : t('loadError');
      setError(message);
    }
  };

  const formatExpiry = (expiresAt: string | null): string => {
    if (!expiresAt) return '-';
    return new Date(expiresAt).toLocaleDateString('nb-NO');
  };

  if (loading) {
    return (
      <Page title={t('inviteCodes')} backTo="/more">
        <Spinner />
      </Page>
    );
  }

  return (
    <Page title={t('inviteCodes')} backTo="/more">
      {error && <ErrorMessage message={error} onRetry={loadCodes} />}

      <div className={styles.block}>
        {codes.length === 0 ? (
          <Card>
            <EmptyState text={t('emptyCodes')} />
          </Card>
        ) : (
          <Card padded={false}>
            <ul className={styles.rows}>
              {codes.map((c) => (
                <li key={c.id} className={styles.row}>
                  <div className={styles.rowHead}>
                    <div className={styles.rowBody}>
                      <span className={styles.code}>{c.code}</span>
                      <span className={styles.rowMeta}>
                        {t('uses')}: {c.uses}
                        {c.max_uses !== null ? ` / ${c.max_uses}` : ''} · {t('expires')}: {formatExpiry(c.expires_at)}
                      </span>
                    </div>
                    <div className={styles.pills}>
                      {c.voice_part && <Pill>{voiceParts.label(c.voice_part)}</Pill>}
                      <Pill tone={c.role === 'member' ? 'neutral' : 'brand'}>{t(`roles.${c.role}`)}</Pill>
                    </div>
                  </div>
                  <div className={styles.rowActions}>
                    <Button variant="ghost" size="sm" onClick={() => void handleCopyLink(c.code)}>
                      {copiedCode === `${window.location.origin}/join?code=${c.code}` ? t('copied') : t('joinLink')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void handleCopyCode(c.code)}>
                      {copiedCode === c.code ? t('copied') : t('copy')}
                    </Button>
                    <span className={styles.spacer} />
                    <Button variant="ghost" size="sm" onClick={() => void handleDelete(c.id)}>
                      {t('delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <Section title={t('newCode')}>
        <Card>
          <form onSubmit={handleSubmit} noValidate>
            <div className={styles.withButton}>
              <Field
                type="text"
                label={t('code')}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="button" variant="secondary" onClick={handleGenerateCode}>
                {t('generateCode')}
              </Button>
            </div>
            <div className={styles.pair}>
              <Field
                as="select"
                label={t('voiceGroup')}
                value={voicePart || ''}
                onChange={(e) => setVoicePart(e.target.value || null)}
              >
                <option value="">{t('none')}</option>
                {voiceParts.parts.map((p) => (
                  <option key={p.code} value={p.code}>
                    {voiceParts.label(p.code)}
                  </option>
                ))}
              </Field>
              <Field
                as="select"
                label={t('roleSelect')}
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                <option value="member">{t(`roles.member`)}</option>
                <option value="editor">{t(`roles.editor`)}</option>
                <option value="admin">{t(`roles.admin`)}</option>
              </Field>
            </div>
            <div className={styles.pair}>
              <Field
                type="number"
                min={1}
                inputMode="numeric"
                label={t('expiresInDays')}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(e.target.value)}
              />
              <Field
                type="number"
                min={1}
                inputMode="numeric"
                label={t('maxUsesLabel')}
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
              />
            </div>
            <div className={styles.formFooter}>
              <Button type="submit">{t('create')}</Button>
            </div>
          </form>
        </Card>
      </Section>
    </Page>
  );
}
