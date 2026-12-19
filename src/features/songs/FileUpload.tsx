import { useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useVoiceParts } from '../../lib/voiceParts';
import { Button, Field, ErrorMessage } from '../../components';
import { uploadFile } from '../../lib/files';
import type { FileKind, SongFile } from '../../types/db';
import styles from './FileUpload.module.css';

export function guessKind(mime: string): FileKind {
  if (mime === 'application/pdf') return 'score';
  if (mime.startsWith('audio/')) return 'audio';
  return 'other';
}

export function FileUpload(props: {
  songId: string;
  onUploaded: (file: SongFile) => void;
}) {
  const { t } = useTranslation('songEdit');
  const voiceParts = useVoiceParts();
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState<Record<string, number>>({});
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [kind, setKind] = useState<FileKind>('score');
  const [voicePart, setVoicePart] = useState<string | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (selectedFiles.length > 0) {
      const guessedKind = guessKind(selectedFiles[0].type);
      setKind(guessedKind);
      setFiles(selectedFiles);
      setUploadError(null);
    }
  };

  const handleUpload = async () => {
    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) {
        setUploadError(t('uploadTooBig'));
        continue;
      }

      setUploading((prev) => ({ ...prev, [file.name]: 0 }));

      try {
        const uploaded = await uploadFile({
          songId: props.songId,
          kind,
          voicePart,
          file,
          onProgress: (fraction) => {
            setUploading((prev) => ({ ...prev, [file.name]: fraction }));
          },
        });
        props.onUploaded(uploaded);
        setUploadError(null);
      } catch (e) {
        setUploadError(e instanceof Error ? e.message : t('uploadError'));
      } finally {
        setUploading((prev) => {
          const { [file.name]: _, ...rest } = prev;
          return rest;
        });
      }
    }
    setFiles([]);
  };

  return (
    <div>
      <div className={styles.drop}>
        <Field
          label={t('chooseFiles')}
          as="input"
          type="file"
          multiple
          onChange={handleFileChange}
        />
      </div>
      <div className={styles.options}>
        <Field
          label={t('kind')}
          as="select"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="score">{t('kindScore')}</option>
          <option value="audio">{t('kindAudio')}</option>
          <option value="lyrics">{t('kindLyrics')}</option>
          <option value="other">{t('kindOther')}</option>
        </Field>
        {kind === 'audio' && (
          <Field
            label={t('voicePart')}
            as="select"
            value={voicePart ?? ''}
            onChange={(e) => setVoicePart(e.target.value || null)}
          >
            <option value="">{t('voiceAll')}</option>
            {voiceParts.parts.map((p) => (
              <option key={p.code} value={p.code}>
                {voiceParts.label(p.code)}
              </option>
            ))}
          </Field>
        )}
      </div>
      {uploadError && <ErrorMessage message={uploadError} />}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => void handleUpload()} disabled={files.length === 0}>
          {t('upload')}
        </Button>
      </div>
      <p className={styles.hint}>{t('uploadHint')}</p>
      <div className={styles.progressContainer}>
        {files.map((file) => {
          const progress = uploading[file.name] ?? 0;
          return (
            <div key={file.name} className={styles.progressRow}>
              <span>{file.name}</span>
              <progress
                role="progressbar"
                aria-valuenow={progress * 100}
                aria-valuemin={0}
                aria-valuemax={100}
                value={progress * 100}
                max={100}
              >
                {progress * 100}%
              </progress>
              <span>{progress === 1 ? t('uploadDone') : t('uploading')}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
