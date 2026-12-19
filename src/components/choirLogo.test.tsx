/**
 * @vitest-environment jsdom
 */
import { describe, expect, test } from 'vitest';
import { render } from '@testing-library/react';
import { ChoirLogo } from './ChoirLogo';
import { CenterCard } from './CenterCard';
import { CHOIR_NAME } from '../config';

describe('ChoirLogo', () => {
  test('renders full variant with correct src and alt', () => {
    const { container } = render(<ChoirLogo />);
    const img = container.querySelector('img');
    const source = container.querySelector('source');
    expect(img).toHaveAttribute('src', '/logo.png');
    expect(img).toHaveAttribute('alt', CHOIR_NAME);
    expect(source).toHaveAttribute('srcset', '/logo-dark.png');
    expect(source).toHaveAttribute('media', '(prefers-color-scheme: dark)');
  });

  test('renders mark variant with correct src and srcset', () => {
    const { container } = render(<ChoirLogo variant="mark" />);
    const img = container.querySelector('img');
    const source = container.querySelector('source');
    expect(img).toHaveAttribute('src', '/mark.png');
    expect(source).toHaveAttribute('srcset', '/mark-dark.png');
  });

  test('alt="" renders empty alt attribute', () => {
    const { container } = render(<ChoirLogo alt="" />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('alt', '');
  });

  test('custom alt string is used when given', () => {
    const { container } = render(<ChoirLogo alt="Custom Logo" />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('alt', 'Custom Logo');
  });
});

describe('CenterCard', () => {
  test('shows the full logo above the choir name on the login and join pages', () => {
    const { container } = render(<CenterCard>innhold</CenterCard>);
    expect(container.querySelector('img')).toHaveAttribute('src', '/logo.png');
  });
});
