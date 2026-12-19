import { describe, expect, it } from 'vitest';
import { fileTitle } from './fileTitle';

describe('fileTitle', () => {
  it('drops the extension and shows underscores as spaces', () => {
    expect(fileTitle('Vær så snill.pdf')).toBe('Vær så snill');
    expect(fileTitle('V_r_s__snill_T1.mp3')).toBe('V r s  snill T1');
    expect(fileTitle('Score v2.final.pdf')).toBe('Score v2.final');
  });

  it('keeps names without an extension, and dot files, as they are', () => {
    expect(fileTitle('README')).toBe('README');
    expect(fileTitle('.pdf')).toBe('.pdf');
    expect(fileTitle('_.pdf')).toBe('_.pdf');
  });
});
