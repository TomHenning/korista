import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  List,
  Page,
  Pill,
  Section,
  Spinner,
} from '../../components';
import { useVoiceParts } from '../../lib/voiceParts';
import { VOICE_COLORS, type VoiceColor, type VoicePartDef } from '../../types/db';
import {
  addVoiceParts,
  countMembersByPart,
  deleteVoicePart,
  fetchVoiceParts,
  missingFromPreset,
  normaliseVoiceCode,
  updateVoicePart,
  setVoicePartSort,
  type PresetId,
  type VoicePartChange,
} from './voicePartsApi';
import styles from './VoicePartsPage.module.css';

const PRESET_IDS: PresetId[] = ['TTBB', 'SSAA', 'SATB'];

export default function VoicePartsPage() {
  const { t } = useTranslation('admin');
  const shared = useVoiceParts();
  const [parts, setParts] = useState<VoicePartDef[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState<VoicePartDef | null>(null);
  const [deleting, setDeleting] = useState<VoicePartDef | null>(null);

  const [code, setCode] = useState('');
  const [nameNb, setNameNb] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [formError, setFormError] = useState<{ code?: string; nameNb?: string; nameEn?: string }>({});

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([fetchVoiceParts(), countMembersByPart()]);
      setParts(p);
      setCounts(c);
      setError(null);
    } catch {
      setError(t('voices.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, then reloads this page and the app-wide list. */
  const change = async (fn: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg === 'duplicate_code' ? t('voices.duplicate') : t('voices.error'));
      return false;
    } finally {
      await Promise.all([load(), shared.reload()]);
      setBusy(false);
    }
  };

  const move = (index: number, delta: -1 | 1) => {
    const a = parts[index];
    const b = parts[index + delta];
    if (!a || !b) return;
    // Swap positions; equal sort values get distinct ones first
    const aSort = a.sort === b.sort ? a.sort + delta : b.sort;
    void change(async () => {
      await setVoicePartSort(a.code, aSort);
      await setVoicePartSort(b.code, a.sort);
    });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalised = normaliseVoiceCode(code);
    const errors = {
      code: normalised ? undefined : t('voices.codeError'),
      nameNb: nameNb.trim() ? undefined : t('voices.nameRequired'),
      nameEn: nameEn.trim() ? undefined : t('voices.nameRequired'),
    };
    setFormError(errors);
    if (!normalised || errors.nameNb || errors.nameEn) return;
    const sort = parts.reduce((max, p) => Math.max(max, p.sort), 0) + 10;
    const ok = await change(() =>
      addVoiceParts([{ code: normalised, name_nb: nameNb.trim(), name_en: nameEn.trim(), sort }])
    );
    if (ok) {
      setCode('');
      setNameNb('');
      setNameEn('');
    }
  };

  const handlePreset = (preset: PresetId) => {
    const missing = missingFromPreset(parts, preset);
    if (missing.length === 0) {
      setError(null);
      setNotice(t('voices.presetDone', { preset }));
      return;
    }
    void change(() => addVoiceParts(missing)).then((ok) => {
      if (ok) setNotice(t('voices.presetAdded', { names: missing.map((p) => p.name_nb).join(', ') }));
    });
  };

  const label = (p: VoicePartDef) => shared.label(p.code) || p.name_nb;

  return (
    <Page title={t('voices.title')} backTo="/more" width="narrow">
      <p className={styles.intro}>{t('voices.intro')}</p>

      {error && <ErrorMessage message={error} />}
      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}

      <Section title={t('voices.list')}>
        {loading ? (
          <Spinner />
        ) : parts.length === 0 ? (
          <Card>
            <EmptyState text={t('voices.empty')} />
          </Card>
        ) : (
          <List label={t('voices.list')}>
            {parts.map((p, i) => {
              const n = counts[p.code] ?? 0;
              return (
                <li key={p.code} className={styles.part}>
                  <div className={styles.partHead}>
                    <span className={styles.partBody}>
                      <span className={styles.partTitle}>
                        <Swatch color={shared.color(p.code)} />
                        {p.name_nb}
                      </span>
                      <span className={styles.partMeta}>
                        {t('voices.code')} {p.code} · {p.name_en}
                      </span>
                    </span>
                    <Pill tone={n > 0 ? 'brand' : 'neutral'}>{t('voices.members', { count: n })}</Pill>
                  </div>
                  <div className={styles.partActions}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy || i === 0}
                      aria-label={t('voices.moveUp', { name: p.name_nb })}
                      onClick={() => move(i, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy || i === parts.length - 1}
                      aria-label={t('voices.moveDown', { name: p.name_nb })}
                      onClick={() => move(i, 1)}
                    >
                      ↓
                    </Button>
                    <span className={styles.spacer} />
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(p)}>
                      {t('voices.edit')}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDeleting(p)}>
                      {t('voices.delete')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </List>
        )}
      </Section>

      <Section title={t('voices.add')}>
        <Card>
          <form onSubmit={handleAdd} noValidate>
            <Field
              label={t('voices.codeLabel')}
              value={code}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={6}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              error={formError.code}
            />
            <p className={styles.hint}>{t('voices.codeHint')}</p>
            <Field
              label={t('voices.nameNb')}
              value={nameNb}
              maxLength={40}
              onChange={(e) => setNameNb(e.target.value)}
              error={formError.nameNb}
            />
            <Field
              label={t('voices.nameEn')}
              value={nameEn}
              maxLength={40}
              onChange={(e) => setNameEn(e.target.value)}
              error={formError.nameEn}
            />
            <div className={styles.footer}>
              <Button type="submit" busy={busy}>
                {t('voices.add')}
              </Button>
            </div>
          </form>
        </Card>
      </Section>

      <Section title={t('voices.presets')}>
        <Card>
          <p className={styles.hint}>{t('voices.presetsText')}</p>
          <div className={styles.presets}>
            {PRESET_IDS.map((id) => (
              <Button key={id} variant="secondary" size="sm" disabled={busy} onClick={() => handlePreset(id)}>
                {id}
              </Button>
            ))}
          </div>
        </Card>
      </Section>

      {editing && (
        <EditDialog
          part={editing}
          color={shared.color(editing.code)}
          onClose={() => setEditing(null)}
          onSave={async (next) => {
            const ok = await change(() => updateVoicePart(editing.code, next));
            if (ok) setEditing(null);
          }}
        />
      )}

      {deleting && (
        <Dialog open onClose={() => setDeleting(null)} title={t('voices.deleteTitle', { name: label(deleting) })}>
          {(counts[deleting.code] ?? 0) > 0 ? (
            <>
              <p>{t('voices.inUse', { count: counts[deleting.code] })}</p>
              <div className={styles.footer}>
                <Button variant="secondary" onClick={() => setDeleting(null)}>
                  {t('close')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>{t('voices.deleteText')}</p>
              <div className={styles.footer}>
                <Button variant="secondary" onClick={() => setDeleting(null)}>
                  {t('cancel')}
                </Button>
                <Button
                  variant="danger"
                  busy={busy}
                  onClick={() =>
                    void change(() => deleteVoicePart(deleting.code)).then((ok) => {
                      if (ok) setDeleting(null);
                    })
                  }
                >
                  {t('voices.delete')}
                </Button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </Page>
  );
}

function Swatch({ color }: { color: VoiceColor }) {
  return <span className={styles.swatch} style={{ '--swatch': `var(--voice-${color})` } as CSSProperties} />;
}

function EditDialog({
  part,
  color: currentColor,
  onClose,
  onSave,
}: {
  part: VoicePartDef;
  color: VoiceColor;
  onClose: () => void;
  onSave: (change: VoicePartChange) => Promise<void>;
}) {
  const { t } = useTranslation('admin');
  const [nameNb, setNameNb] = useState(part.name_nb);
  const [nameEn, setNameEn] = useState(part.name_en);
  const [color, setColor] = useState(currentColor);
  const [saving, setSaving] = useState(false);
  const valid = nameNb.trim() !== '' && nameEn.trim() !== '';

  return (
    <Dialog open onClose={onClose} title={t('voices.editTitle', { name: part.name_nb })}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          setSaving(true);
          await onSave({ name_nb: nameNb.trim(), name_en: nameEn.trim(), color });
          setSaving(false);
        }}
      >
        <Field label={t('voices.nameNb')} value={nameNb} maxLength={40} onChange={(e) => setNameNb(e.target.value)} />
        <Field label={t('voices.nameEn')} value={nameEn} maxLength={40} onChange={(e) => setNameEn(e.target.value)} />
        <fieldset className={styles.colors}>
          <legend>{t('voices.color')}</legend>
          {VOICE_COLORS.map((c) => (
            <label key={c} className={styles.color}>
              <input type="radio" name="voice-color" checked={color === c} onChange={() => setColor(c)} />
              <Swatch color={c} />
              {t(`voices.colors.${c}`)}
            </label>
          ))}
        </fieldset>
        <div className={styles.footer}>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" busy={saving} disabled={!valid}>
            {t('save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
