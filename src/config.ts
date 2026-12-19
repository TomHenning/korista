// Build-time configuration from VITE_* env variables.
//   VITE_CHOIR_NAME, VITE_CHOIR_SHORT_NAME: the choir's name (default 'Koret').
//   VITE_BRAND_COLOR, VITE_BRAND_COLOR_DARK: accent colour as #rrggbb for light and dark mode.
//   VITE_APP_VERSION: set from package.json by vite.config.ts, not by the environment.
//   VITE_DEFAULT_LANGUAGE: nb or en, for visitors whose browser asks for neither (default en).
//   VITE_DEMO_PASSWORD: only for the public demo (docs/DEMO.md): the shared demo accounts' password.
//   VITE_TURNSTILE_SITE_KEY: only for the public demo: Cloudflare Turnstile's site key for its login.
import { parseLanguage, type Language } from './i18n/language';

declare global {
  interface ImportMetaEnv {
    readonly VITE_CHOIR_NAME?: string;
    readonly VITE_CHOIR_SHORT_NAME?: string;
    readonly VITE_BRAND_COLOR?: string;
    readonly VITE_BRAND_COLOR_DARK?: string;
    readonly VITE_APP_VERSION: string;
    readonly VITE_DEMO_PASSWORD?: string;
    readonly VITE_TURNSTILE_SITE_KEY?: string;
    readonly VITE_DEFAULT_LANGUAGE?: string;
  }
}

export const CHOIR_NAME: string = import.meta.env.VITE_CHOIR_NAME?.trim() || 'Koret';
export const CHOIR_SHORT_NAME: string = import.meta.env.VITE_CHOIR_SHORT_NAME?.trim() || CHOIR_NAME;
/** The language for visitors whose browser asks for neither Norwegian nor English. */
export const DEFAULT_LANGUAGE: Language = parseLanguage(import.meta.env.VITE_DEFAULT_LANGUAGE) ?? 'en';
/** Set only in the public demo, where the login page offers the shared demo accounts instead. */
export const DEMO_PASSWORD: string | null = import.meta.env.VITE_DEMO_PASSWORD?.trim() || null;
/** In the demo: the demo logins wait for Cloudflare Turnstile's check. */
export const TURNSTILE_SITE_KEY: string | null = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || null;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A #rrggbb colour, or null for anything else (the value ends up in CSS). */
export function parseHexColor(value: string | undefined): string | null {
  const v = value?.trim();
  return v && HEX.test(v) ? v.toLowerCase() : null;
}

/** Black or white, whichever reads better on the given #rrggbb background (WCAG luminance). */
export function textColorOn(hex: string): '#ffffff' | '#14151a' {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Contrast with white is 1.05 / (L + 0.05); with near-black about (L + 0.05) / 0.06.
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.06 ? '#ffffff' : '#14151a';
}

export const BRAND_COLOR: string | null = parseHexColor(import.meta.env.VITE_BRAND_COLOR);
export const BRAND_COLOR_DARK: string | null =
  parseHexColor(import.meta.env.VITE_BRAND_COLOR_DARK) ?? BRAND_COLOR;

/** Puts the configured brand colours into the design tokens (src/styles/global.css). */
export function applyBrandColors(root: HTMLElement = document.documentElement): void {
  if (BRAND_COLOR) {
    root.style.setProperty('--brand-light', BRAND_COLOR);
    root.style.setProperty('--brand-text-light', textColorOn(BRAND_COLOR));
  }
  if (BRAND_COLOR_DARK) {
    root.style.setProperty('--brand-dark', BRAND_COLOR_DARK);
    root.style.setProperty('--brand-text-dark', textColorOn(BRAND_COLOR_DARK));
  }
}
