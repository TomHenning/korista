import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseDate, parseTime, showDate } from '../lib/dateInput';
import { Field } from './Field';
import { Icon } from './Icon';
import styles from './ui.module.css';

type Props = {
  label: string;
  /** yyyy-mm-dd for a date, HH:MM for a time, '' when empty or not readable. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
};

// Keeps the typed text while the parent holds the parsed value; text that cannot be read
// gives the parent '' and shows a hint once the field is left.
function useTyped(value: string, onChange: (value: string) => void, parse: (text: string) => string | null, show: (value: string) => string) {
  const [text, setText] = useState(() => show(value));
  const [unreadable, setUnreadable] = useState(false);

  useEffect(() => {
    if ((parse(text) ?? '') !== value) setText(show(value));
    // Only a new value from outside (a loaded form, the calendar) replaces the text
  }, [value]);

  return {
    text,
    unreadable,
    change(next: string) {
      setText(next);
      const parsed = parse(next);
      if (parsed !== null) setUnreadable(false);
      onChange(parsed ?? '');
    },
    blur() {
      const parsed = parse(text);
      if (parsed) setText(show(parsed));
      setUnreadable(parsed === null);
    },
  };
}

export function DateField({ label, value, onChange, error }: Props) {
  const { t } = useTranslation();
  const typed = useTyped(value, onChange, parseDate, showDate);
  const calendar = useRef<HTMLInputElement>(null);

  return (
    <Field
      label={label}
      inputMode="decimal"
      autoComplete="off"
      placeholder={t('dateField.datePlaceholder')}
      value={typed.text}
      onChange={(e) => typed.change(e.target.value)}
      onBlur={typed.blur}
      error={typed.unreadable ? t('dateField.dateUnreadable') : error}
      end={
        <>
          <input
            ref={calendar}
            type="date"
            className={styles.pickerSource}
            tabIndex={-1}
            aria-hidden="true"
            value={value}
            onChange={(e) => typed.change(showDate(e.target.value))}
          />
          <button
            type="button"
            className={styles.inputEnd}
            aria-label={t('dateField.openCalendar')}
            onClick={() => calendar.current?.showPicker()}
          >
            <Icon>
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </Icon>
          </button>
        </>
      }
    />
  );
}

export function TimeField({ label, value, onChange, error }: Props) {
  const { t } = useTranslation();
  const typed = useTyped(value, onChange, parseTime, (time) => time);

  return (
    <Field
      label={label}
      inputMode="decimal"
      autoComplete="off"
      placeholder={t('dateField.timePlaceholder')}
      value={typed.text}
      onChange={(e) => typed.change(e.target.value)}
      onBlur={typed.blur}
      error={typed.unreadable ? t('dateField.timeUnreadable') : error}
    />
  );
}
