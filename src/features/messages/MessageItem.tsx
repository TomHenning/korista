import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { formatTime } from '../../lib/format';
import { useVoiceParts } from '../../lib/voiceParts';
import { CHOIR_NAME } from '../../config';
import { AvatarPicture, Button, Dialog, Field } from '../../components';
import type { MessageView } from './api';
import { linkify } from './linkify';
import styles from './MessageItem.module.css';

interface MessageItemProps {
  message: MessageView;
  own: boolean;
  onEdit: (id: string, body: string) => void;
  onDelete: (id: string) => void;
  onOpenComments?: (id: string) => void;
  /** Follows a message by the same author: no avatar or name of its own. */
  grouped?: boolean;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export default function MessageItem({
  message,
  own,
  onEdit,
  onDelete,
  onOpenComments,
  grouped = false,
}: MessageItemProps) {
  const { t } = useTranslation('messages');
  const voiceParts = useVoiceParts();
  const [isEditing, setIsEditing] = useState(false);
  const [editBody, setEditBody] = useState(message.body);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const handleEdit = () => {
    const trimmed = editBody.trim();
    if (trimmed) {
      onEdit(message.id, trimmed);
      setIsEditing(false);
    }
  };

  const handleCancelEdit = () => {
    setEditBody(message.body);
    setIsEditing(false);
  };

  const handleDelete = () => {
    onDelete(message.id);
    setShowDeleteDialog(false);
  };

  const renderBody = () => {
    if (isEditing) {
      return (
        <Field
          as="textarea"
          value={editBody}
          onChange={(e) => setEditBody(e.target.value)}
          label={t('edit')}
          aria-label={t('edit')}
        />
      );
    }
    return <>{linkify(message.body)}</>;
  };

  const renderActions = () => {
    if (isEditing) {
      return (
        <div className={styles.editActions}>
          <Button type="button" size="sm" variant="primary" onClick={handleEdit}>
            {t('save')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={handleCancelEdit}>
            {t('cancel')}
          </Button>
        </div>
      );
    }

    if (own) {
      return (
        <div className={`${styles.editActions} ${styles.ownActions}`}>
          <Button type="button" size="sm" variant="ghost" onClick={() => setIsEditing(true)}>
            {t('edit')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setShowDeleteDialog(true)}>
            {t('delete')}
          </Button>
        </div>
      );
    }

    return null;
  };

  const renderCommentButton = () => {
    if (!onOpenComments) return null;

    const count = message.comment_count;
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => onOpenComments(message.id)}>
        {count > 0 ? t('comments', { count }) : t('comment')}
      </Button>
    );
  };

  // Own messages need no name; a grouped message keeps its author for screen readers only
  const renderHeader = () => (
    <div className={grouped ? styles.srOnly : styles.header}>
      {message.as_choir ? (
        <span className={`${styles.author} ${styles.choir}`}>{CHOIR_NAME}</span>
      ) : (
        !own && <span className={styles.author}>{message.author_name}</span>
      )}
      {!message.as_choir && !own && message.author_voice_part && (
        <span className={styles.meta}>{message.author_voice_part}</span>
      )}
      <span className={styles.meta}>{formatTime(message.created_at)}</span>
      {message.edited_at && <span className={styles.meta}>{t('edited')}</span>}
    </div>
  );

  const showAvatar = !own && !message.as_choir;
  const voice = message.author_voice_part;
  // A choir post looks the same whoever wrote it; the own-bubble colours would clash with the card
  const classes = [
    styles.item,
    message.as_choir ? styles.choirPost : own && styles.own,
    grouped && styles.grouped,
  ];

  return (
    <div className={classes.filter(Boolean).join(' ')}>
      {showAvatar && (
        <span
          className={grouped ? styles.avatarSpace : styles.avatar}
          style={voice ? ({ '--avatar': `var(--voice-${voiceParts.color(voice)})` } as CSSProperties) : undefined}
          aria-hidden="true"
        >
          {!grouped && (
            <AvatarPicture
              userId={message.author_id}
              version={message.author_avatar}
              fallback={initials(message.author_name)}
            />
          )}
        </span>
      )}
      <div className={styles.content}>
        {renderHeader()}
        <div className={styles.bubble}>{renderBody()}</div>
        <div className={styles.actions}>
          {renderCommentButton()}
          {renderActions()}
        </div>
      </div>
      <Dialog
        open={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        title={t('deleteConfirm')}
      >
        <div className={styles.editActions}>
          <Button type="button" variant="secondary" onClick={() => setShowDeleteDialog(false)}>
            {t('cancel')}
          </Button>
          <Button type="button" variant="danger" onClick={handleDelete}>
            {t('delete')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
