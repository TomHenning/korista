import type { ReactNode } from 'react';
import styles from './Choice.module.css';

export interface ChoiceOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Colour when chosen: positive (green), negative (red) or neutral (brand). */
  tone?: 'positive' | 'negative' | 'neutral';
}

export interface ChoiceProps<T extends string> {
  options: ChoiceOption<T>[];
  value: T | null | undefined;
  onChange: (value: T) => void;
  disabled?: boolean;
  label: string;
}

/** A row of toggle buttons where one can be chosen, e.g. Kommer / Kommer ikke. */
export function Choice<T extends string>({ options, value, onChange, disabled, label }: ChoiceProps<T>) {
  return (
    <div className={styles.choice} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={[styles.option, value === o.value && styles[o.tone ?? 'neutral']].filter(Boolean).join(' ')}
          aria-pressed={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
