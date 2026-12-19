import { forwardRef, ButtonHTMLAttributes } from 'react';
import styles from './ui.module.css';
import { Spinner } from './Feedback';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** sm: compact (page header, toolbars, inside list rows). Default md. */
  size?: 'md' | 'sm';
  /** Full width, e.g. the main button of a form on a phone. */
  block?: boolean;
  busy?: boolean;
}

/** Joins class names, ignoring falsy values. */
function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Button with variants and a busy state.
 * Busy shows a spinner, disables the button and sets aria-busy.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'primary',
      size = 'md',
      block = false,
      busy = false,
      disabled,
      className,
      type = 'button',
      children,
      ...rest
    },
    ref
  ) {
    return (
      <button
        {...rest}
        ref={ref}
        type={type}
        disabled={disabled || busy}
        aria-busy={busy ? true : undefined}
        className={cn(
          styles.button,
          styles[variant],
          size === 'sm' && styles.small,
          block && styles.block,
          busy && styles.busy,
          className
        )}
      >
        {busy && <Spinner aria-hidden="true" />}
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
export default Button;
