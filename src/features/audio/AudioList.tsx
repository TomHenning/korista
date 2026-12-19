import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { fileTitle } from '../../lib/fileTitle';
import { useVoiceParts } from '../../lib/voiceParts';
import { Card } from '../../components';
import { useAudio } from './useAudio';
import { AudioPlayer } from './AudioPlayer';
import type { SongFile } from '../../types/db';
import styles from './AudioList.module.css';

export function sortAudioFiles(files: SongFile[], myVoicePart: string | null): SongFile[] {
  // Create a stable sort that preserves original order within groups
  const withIndex = files.map((file, index) => ({ file, index }));
  
  withIndex.sort((a, b) => {
    const aFile = a.file;
    const bFile = b.file;
    
    // Group 1: files matching user's voice part (only if user has a voice part)
    const aGroup = myVoicePart !== null && aFile.voice_part === myVoicePart ? 0 :
                   aFile.voice_part === null ? 1 : 2;
    const bGroup = myVoicePart !== null && bFile.voice_part === myVoicePart ? 0 :
                   bFile.voice_part === null ? 1 : 2;
    
    if (aGroup !== bGroup) {
      return aGroup - bGroup;
    }
    
    // Within same group, maintain original order (stable sort)
    return a.index - b.index;
  });
  
  return withIndex.map((item) => item.file);
}

export function AudioList({
  files,
  myVoicePart,
}: {
  files: SongFile[];
  myVoicePart: string | null;
}) {
  const { t } = useTranslation('audio');
  const voiceParts = useVoiceParts();
  const { playFile } = useAudio();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  
  const sortedFiles = sortAudioFiles(files, myVoicePart);
  
  // Auto-select first file when files change
  useEffect(() => {
    if (sortedFiles.length > 0 && selectedId === null) {
      setSelectedId(sortedFiles[0].id);
    }
  }, [sortedFiles, selectedId]);
  
  const handleSelect = (file: SongFile) => {
    setSelectedId(file.id);
    playFile(file.id, {
      title: fileTitle(file.filename),
      voicePart: file.voice_part,
    }).catch(() => {});
  };
  
  if (files.length === 0) {
    return null;
  }
  
  const selected = files.find((f) => f.id === selectedId);

  return (
    <Card className={styles.card} padded={false}>
      <ul className={styles.list}>
        {sortedFiles.map((file) => {
          const isSelected = selectedId === file.id;
          return (
            <li key={file.id} className={styles.item}>
              <button
                type="button"
                className={styles.row}
                aria-pressed={isSelected}
                onClick={() => handleSelect(file)}
              >
                {isSelected && <span className={styles.selectedIndicator} aria-hidden="true" />}
                <span className={styles.filename}>{fileTitle(file.filename)}</span>
                <span className={styles.voicePart}>
                  {file.voice_part ? voiceParts.label(file.voice_part) : t('voicePart.all')}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className={styles.playerWrapper}>
          <AudioPlayer
            fileId={selected.id}
            meta={{ title: fileTitle(selected.filename), voicePart: selected.voice_part }}
          />
        </div>
      )}
    </Card>
  );
}
