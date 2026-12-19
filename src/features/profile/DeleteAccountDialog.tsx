import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, Button, Field } from '../../components';

interface DeleteAccountDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirmed: () => Promise<void>;
}

export function DeleteAccountDialog({ open, onClose, onConfirmed }: DeleteAccountDialogProps) {
  const { t } = useTranslation('profile');
  const [confirmationText, setConfirmationText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (confirmationText !== t('deleteWord')) {
      setError(t('deleteTypeHint'));
      return;
    }

    setConfirming(true);
    setError(null);
    try {
      await onConfirmed();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('deleteError'));
    } finally {
      setConfirming(false);
    }
  };

  const handleClose = () => {
    setConfirmationText('');
    setError(null);
    onClose();
  };

  return (
    <Dialog open={open} onClose={handleClose} title={t('deleteTitle')}>
      <p>{t('deleteText')}</p>
      <Field
        label={t('deleteTypeHint')}
        value={confirmationText}
        onChange={(e) => setConfirmationText(e.target.value)}
        autoComplete="off"
      />
      {error && <p style={{ color: 'var(--color-danger)', marginTop: '0.5rem' }}>{error}</p>}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        <Button variant="secondary" onClick={handleClose} disabled={confirming}>
          {t('cancel')}
        </Button>
        <Button
          variant="danger"
          onClick={handleConfirm}
          disabled={confirming || confirmationText !== t('deleteWord')}
        >
          {t('deleteConfirm')}
        </Button>
      </div>
    </Dialog>
  );
}
