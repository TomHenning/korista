import { CHOIR_NAME } from '../config';
import { darkMediaQuery, useThemePref } from '../lib/theme';

export function ChoirLogo({ variant = 'full', className, alt }: { variant?: 'full' | 'mark'; className?: string; alt?: string }) {
  const theme = useThemePref();
  const light = variant === 'full' ? '/logo.png' : '/mark.png';
  const dark = variant === 'full' ? '/logo-dark.png' : '/mark-dark.png';
  return (
    <picture>
      <source srcSet={dark} media={darkMediaQuery(theme)} />
      <img src={light} alt={alt ?? CHOIR_NAME} className={className} />
    </picture>
  );
}
