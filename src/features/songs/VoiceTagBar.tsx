import { useState, type CSSProperties, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components';
import { useVoiceParts } from '../../lib/voiceParts';
import styles from './VoiceTagBar.module.css';

/** Tags each non-empty line of `text` for the given parts, `[line]{T1+B1}`, or a name, `[line]{@Per}`. A tag cannot span lines. */
export function tagLines(text: string, codes: string[]): string {
  return text
    .split('\n')
    .map((line) => (line.trim() ? `[${line}]{${codes.join('+')}}` : line))
    .join('\n');
}

/** Removes the voice tags in `text` and keeps their words. */
export function untag(text: string): string {
  return text.replace(/\[([^\]\n]+)\]\{(?:[A-Z0-9+]+|@[^{}[\]\n]{1,40})\}/g, '$1');
}

/** A name that fits in a tag: no brackets, braces or line breaks, at most 40 characters. */
export function tagName(name: string): string {
  return name.replace(/[{}[\]\n]/g, '').trim().slice(0, 40).trim();
}

type Props = {
  textarea: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
};

/** Marks the selected lyrics as sung by some voice parts, so they show in the parts' colours. */
export function VoiceTagBar({ textarea, value, onChange }: Props) {
  const { t } = useTranslation('songEdit');
  const voiceParts = useVoiceParts();
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [hint, setHint] = useState(false);

  const toggle = (code: string) =>
    setChosen(chosen.includes(code) ? chosen.filter((c) => c !== code) : [...chosen, code]);

  /** Changes the selected text; false when nothing is selected. */
  function replaceSelection(change: (selected: string) => string): boolean {
    const el = textarea.current;
    if (!el || el.selectionStart === el.selectionEnd) {
      setHint(true);
      return false;
    }
    setHint(false);
    const { selectionStart: start, selectionEnd: end, scrollTop } = el;
    const next = change(value.slice(start, end));
    onChange(value.slice(0, start) + next + value.slice(end));
    // Keep the changed text selected so it can be changed again, and the text box where it was:
    // a new value and a new selection both scroll the box, to its end and to the selection's end
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(start, start + next.length);
      el.scrollTop = scrollTop;
    });
    return true;
  }

  function apply() {
    // Each passage is for its own parts: start the next one from none
    if (replaceSelection((selected) => tagLines(untag(selected), codes))) setChosen([]);
  }

  function applyName() {
    if (replaceSelection((selected) => tagLines(untag(selected), [`@${tagName(name)}`]))) setName('');
  }

  const codes = voiceParts.parts.map((p) => p.code).filter((c) => chosen.includes(c));

  return (
    <fieldset className={styles.bar}>
      <legend>{t('voiceTags')}</legend>
      <div className={styles.parts}>
        {voiceParts.parts.map((p) => (
          <label key={p.code} className={styles.part}>
            <input type="checkbox" checked={chosen.includes(p.code)} onChange={() => toggle(p.code)} />
            <span
              className={styles.swatch}
              style={{ '--swatch': `var(--voice-${voiceParts.color(p.code)})` } as CSSProperties}
            />
            {voiceParts.label(p.code)}
          </label>
        ))}
      </div>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="sm"
          disabled={codes.length === 0}
          onClick={apply}
        >
          {t('voiceTagApply')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => replaceSelection(untag)}>
          {t('voiceTagRemove')}
        </Button>
      </div>
      <div className={styles.named}>
        <label htmlFor="voice-tag-name">{t('voiceTagName')}</label>
        <div className={styles.nameRow}>
          <input
            id="voice-tag-name"
            className={styles.nameInput}
            value={name}
            maxLength={40}
            placeholder={t('voiceTagNamePlaceholder')}
            onChange={(e) => setName(e.target.value)}
          />
          <Button variant="secondary" size="sm" disabled={tagName(name) === ''} onClick={applyName}>
            {t('voiceTagNameApply')}
          </Button>
        </div>
      </div>
      {hint && (
        <p role="status" className={styles.hint}>
          {t('voiceTagHint')}
        </p>
      )}
    </fieldset>
  );
}
