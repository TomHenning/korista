import {
  forwardRef,
  useId,
  InputHTMLAttributes,
  TextareaHTMLAttributes,
  SelectHTMLAttributes,
  ReactNode,
  Ref,
} from 'react';
import styles from './ui.module.css';

type FieldBase = {
  label: string;
  error?: string;
  /** Shown inside the control at its end, such as a picker button. */
  end?: ReactNode;
};

export type InputFieldProps = FieldBase &
  InputHTMLAttributes<HTMLInputElement> & {
    as?: 'input';
  };

export type TextareaFieldProps = FieldBase &
  TextareaHTMLAttributes<HTMLTextAreaElement> & {
    as: 'textarea';
  };

export type SelectFieldProps = FieldBase &
  SelectHTMLAttributes<HTMLSelectElement> & {
    as: 'select';
    children?: ReactNode;
  };

export type FieldProps = InputFieldProps | TextareaFieldProps | SelectFieldProps;

type FieldRef = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * Form field: label associated with the control via useId (or the id prop),
 * error text linked with aria-describedby and aria-invalid.
 */
export const Field = forwardRef<FieldRef, FieldProps>(function Field(
  props,
  ref
) {
  const generatedId = useId();
  const fieldId = props.id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const { label, error, end } = props;

  const a11y = {
    id: fieldId,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? errorId : undefined,
  } as const;

  let control: ReactNode;
  if (props.as === 'select') {
    const {
      label: _label,
      error: _error,
      end: _end,
      as: _as,
      id: _id,
      className,
      children,
      ...selectRest
    } = props;
    control = (
      <select
        {...selectRest}
        {...a11y}
        ref={ref as Ref<HTMLSelectElement>}
        className={[styles.input, className].filter(Boolean).join(' ')}
      >
        {children}
      </select>
    );
  } else if (props.as === 'textarea') {
    const {
      label: _label,
      error: _error,
      end: _end,
      as: _as,
      id: _id,
      className,
      ...textareaRest
    } = props;
    control = (
      <textarea
        {...textareaRest}
        {...a11y}
        ref={ref as Ref<HTMLTextAreaElement>}
        className={[styles.input, className].filter(Boolean).join(' ')}
      />
    );
  } else {
    const {
      label: _label,
      error: _error,
      end: _end,
      as: _as,
      id: _id,
      className,
      ...inputRest
    } = props;
    control = (
      <input
        {...inputRest}
        {...a11y}
        ref={ref as Ref<HTMLInputElement>}
        className={[styles.input, className].filter(Boolean).join(' ')}
      />
    );
  }

  return (
    <div className={styles.field}>
      <label htmlFor={fieldId} className={styles.label}>
        {label}
      </label>
      {end ? (
        <div className={styles.inputWrap}>
          {control}
          {end}
        </div>
      ) : (
        control
      )}
      {error && (
        <div id={errorId} className={styles.error}>
          {error}
        </div>
      )}
    </div>
  );
});

Field.displayName = 'Field';
export default Field;
