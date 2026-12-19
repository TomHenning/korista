import { useState, type ReactNode } from 'react';
import { useAvatarUrl } from '../lib/avatars';
import styles from './AvatarPicture.module.css';

type Props = {
  userId: string | null | undefined;
  /** profiles.avatar_version: null when the member has no picture. */
  version: string | null | undefined;
  /** Shown without a picture, while it loads or when it cannot be fetched: usually initials. */
  fallback: ReactNode;
};

/** A member's profile picture filling its round container, or the fallback. */
export function AvatarPicture({ userId, version, fallback }: Props) {
  const url = useAvatarUrl(userId, version);
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) return <>{fallback}</>;
  return <img className={styles.picture} src={url} alt="" onError={() => setFailed(url)} />;
}
