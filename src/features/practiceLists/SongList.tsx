import { useTranslation } from 'react-i18next';
import { List, ListItem, Pill } from '../../components';
import type { PracticeListSong } from './api';
import styles from './SongList.module.css';

/** A practice list's songs in order, numbered, each opening its song page. */
export default function SongList({ songs, label }: { songs: PracticeListSong[]; label?: string }) {
  const { t } = useTranslation('practiceLists');
  return (
    <List label={label}>
      {songs.map((song, index) => (
        <ListItem
          key={song.id}
          to={`/songs/${song.id}`}
          title={song.title}
          subtitle={song.composer ?? undefined}
          start={<span className={styles.number}>{index + 1}</span>}
          end={song.hasScore ? <Pill tone="neutral">{t('hasScore')}</Pill> : undefined}
        />
      ))}
    </List>
  );
}
