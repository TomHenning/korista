import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect } from 'vitest';
import Page from './Page';

function contentOf(text: string): HTMLElement {
  const el = screen.getByText(text).closest('[data-width]');
  if (!(el instanceof HTMLElement)) throw new Error('no content wrapper');
  return el;
}

describe('Page width', () => {
  it('uses the normal width by default', () => {
    render(
      <MemoryRouter>
        <Page title="T">body</Page>
      </MemoryRouter>
    );
    expect(contentOf('body').dataset.width).toBe('normal');
  });

  it('passes narrow and wide through', () => {
    render(
      <MemoryRouter>
        <Page title="A" width="narrow">form</Page>
        <Page title="B" width="wide">table</Page>
      </MemoryRouter>
    );
    expect(contentOf('form').dataset.width).toBe('narrow');
    expect(contentOf('table').dataset.width).toBe('wide');
  });
});
