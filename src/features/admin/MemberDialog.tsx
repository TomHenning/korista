import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  Button,
  Field,
  ErrorMessage,
} from '../../components';
import type { Profile, VoicePart, Role, MemberStatus } from '../../types/db';
import { approveMember, updateMember, deletePendingMember } from './api';
import { useVoiceParts } from '../../lib/voiceParts';
import styles from './admin.module.css';

export interface MemberDialogProps {
  member: Profile;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const ROLE_OPTIONS: Array<{ value: Role; labelKey: string }> = [
  { value: 'member', labelKey: 'roles.member' },
  { value: 'editor', labelKey: 'roles.editor' },
  { value: 'admin', labelKey: 'roles.admin' },
];

const STATUS_OPTIONS: Array<{ value: MemberStatus; labelKey: string }> = [
  { value: 'pending', labelKey: 'statuses.pending' },
  { value: 'active', labelKey: 'statuses.active' },
  { value: 'inactive', labelKey: 'statuses.inactive' },
];

export function MemberDialog({ member, open, onClose, onSaved }: MemberDialogProps) {
  const { t } = useTranslation('admin');
  const voiceParts = useVoiceParts();
  const [voicePart, setVoicePart] = useState<VoicePart | null>(member.voice_part);
  const [role, setRole] = useState<Role>(member.role);
  const [status, setStatus] = useState<MemberStatus>(member.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'block' | 'delete' | null>(null);

  useEffect(() => {
    if (open) {
      setVoicePart(member.voice_part);
      setRole(member.role);
      setStatus(member.status);
      setError(null);
      setConfirming(null);
    }
  }, [open, member]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : t('saveError');
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleSave = () =>
    run(() =>
      member.status === 'pending'
        ? approveMember(member.id, voicePart, role)
        : updateMember(member.id, { voice_part: voicePart, role, status })
    );

  // Blocking keeps the account but makes it inactive, so the person cannot join with a code or ask again
  const handleConfirm = () =>
    run(() =>
      confirming === 'delete'
        ? deletePendingMember(member.id)
        : updateMember(member.id, { status: 'inactive' })
    );

  const handleClose = () => {
    if (!busy) {
      onClose();
    }
  };

  const isPending = member.status === 'pending';

  return (
    <Dialog open={open} onClose={handleClose} title={member.full_name}>
      <div>
        <dl className={styles.facts}>
          <div>
            <dt>{t('memberDialog.email')}</dt>
            <dd>{member.email}</dd>
          </div>
          {member.phone && (
            <div>
              <dt>{t('memberDialog.phone')}</dt>
              <dd>{member.phone}</dd>
            </div>
          )}
        </dl>
        <Field
          as="select"
          label={t('voicePart')}
          value={voicePart || ''}
          onChange={(e) => setVoicePart((e.target.value || null) as VoicePart | null)}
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
          label={t('role')}
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          {ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {t(opt.labelKey)}
            </option>
          ))}
        </Field>
        {!isPending && (
          <Field
            as="select"
            label={t('status')}
            value={status}
            onChange={(e) => setStatus(e.target.value as MemberStatus)}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.labelKey)}
              </option>
            ))}
          </Field>
        )}
        {error && <ErrorMessage message={error} />}
        {isPending && confirming !== null && (
          <div className={styles.confirm} role="group" aria-label={t(`memberDialog.${confirming}`)}>
            <p>{t(`memberDialog.${confirming}Confirm`, { name: member.full_name })}</p>
            <div className={styles.dialogActions}>
              <Button variant="secondary" onClick={() => setConfirming(null)} disabled={busy}>
                {t('cancel')}
              </Button>
              <Button variant="danger" onClick={handleConfirm} busy={busy}>
                {t(`memberDialog.${confirming}`)}
              </Button>
            </div>
          </div>
        )}
        {isPending && confirming === null && (
          <div className={styles.rejectActions}>
            <Button variant="ghost" size="sm" onClick={() => setConfirming('block')} disabled={busy}>
              {t('memberDialog.block')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming('delete')} disabled={busy}>
              {t('memberDialog.delete')}
            </Button>
          </div>
        )}
        {confirming === null && (
          <div className={styles.dialogActions}>
            <Button variant="secondary" onClick={handleClose} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button onClick={handleSave} busy={busy}>
              {isPending ? t('approve') : t('save')}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
