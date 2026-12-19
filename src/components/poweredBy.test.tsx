/**
 * @vitest-environment jsdom
 */
import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { KORISTA_SOURCE_URL, PoweredBy } from './PoweredBy';

describe('PoweredBy', () => {
  test('links to Korista\'s source code in a new tab', () => {
    render(<PoweredBy />);
    const link = screen.getByRole('link', { name: 'Korista' });
    expect(link).toHaveAttribute('href', 'https://github.com/TomHenning/korista');
    expect(KORISTA_SOURCE_URL).toBe('https://github.com/TomHenning/korista');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
