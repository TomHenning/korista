import { describe, it, expect } from 'vitest';
import { parseHexColor, textColorOn } from './config';

describe('brand colour configuration', () => {
  it('accepts only #rrggbb', () => {
    expect(parseHexColor(' #7A1F2B ')).toBe('#7a1f2b');
    for (const bad of [undefined, '', 'red', '#fff', '#7a1f2b; background: url(x)', '7a1f2b']) {
      expect(parseHexColor(bad)).toBeNull();
    }
  });

  it('picks readable text on the brand colour', () => {
    expect(textColorOn('#7a1f2b')).toBe('#ffffff'); // maroon: white text
    expect(textColorOn('#f6bc7d')).toBe('#14151a'); // peach: dark text
    expect(textColorOn('#5e6ad2')).toBe('#ffffff');
  });
});
