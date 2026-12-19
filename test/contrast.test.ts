// @vitest-environment node
// Every text colour in the design tokens must be readable on the backgrounds it is used on
// (WCAG AA, 4.5:1 for normal text), in the light and the dark theme.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// Read from disk: the test setup turns CSS imports into empty modules
const css = readFileSync('src/styles/global.css', 'utf8');

type Tokens = Record<string, string>;

function block(selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

const light = block(':root');
const dark = { ...light, ...block(":root[data-theme='dark']") };

function rgb(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

// Resolves var() chains and the color-mix(in srgb, X N%, transparent) tints, laid over --surface
function color(tokens: Tokens, name: string): number[] {
  const value = tokens[name];
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  if (alias) return color(tokens, alias[1]);
  const tint = value.match(/^color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, transparent\)$/);
  if (tint) {
    const share = Number(tint[2]) / 100;
    const over = color(tokens, 'surface');
    return color(tokens, tint[1]).map((c, i) => c * share + over[i] * (1 - share));
  }
  return rgb(value);
}

function luminance([r, g, b]: number[]): number {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(tokens: Tokens, text: string, background: string): number {
  const [a, b] = [luminance(color(tokens, text)), luminance(color(tokens, background))].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

const voices = Object.keys(light).filter((name) => name.startsWith('voice-'));
const PAIRS: [string, string[]][] = [
  ['text', ['bg', 'surface', 'surface-sunken', 'surface-hover', 'brand-soft', 'brand-soft-strong']],
  ['text-muted', ['bg', 'surface', 'surface-sunken', 'surface-hover']],
  ['text-subtle', ['bg', 'surface', 'surface-sunken']],
  ['brand', ['bg', 'surface', 'brand-soft']],
  ['brand-text', ['brand']],
  ['danger', ['bg', 'surface', 'danger-soft']],
  ['danger-text', ['danger']],
  ['success', ['bg', 'surface', 'success-soft']],
  ['warning', ['bg', 'surface', 'warning-soft']],
  ...voices.map((voice): [string, string[]] => [voice, ['bg', 'surface']]),
];

describe.each([
  ['light', light],
  ['dark', dark],
])('colour contrast in the %s theme', (_theme, tokens) => {
  it.each(PAIRS.flatMap(([text, backgrounds]) => backgrounds.map((bg) => [text, bg])))(
    '--%s on --%s reaches 4.5:1',
    (text, background) => {
      expect(contrast(tokens, text, background)).toBeGreaterThanOrEqual(4.5);
    }
  );
});

describe('dark theme', () => {
  it('has the same values for the system setting and for the user choice', () => {
    expect(block(":root:not([data-theme='light'])")).toEqual(block(":root[data-theme='dark']"));
  });
});
