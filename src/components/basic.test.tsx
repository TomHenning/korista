/**
 * @vitest-environment jsdom
 */
import '../i18n';
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import Button from './Button';
import { Field } from './Field';
import Page from './Page';
import { EmptyState, ErrorMessage } from './Feedback';
import { CHOIR_NAME } from '../config';

describe('Button', () => {
  test('busy shows spinner, disables button and sets aria-busy', async () => {
    const handleClick = vi.fn();
    render(
      <Button busy onClick={handleClick}>
        Click me
      </Button>
    );
    const btn = screen.getByRole('button', { name: /click me/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText('Laster …')).toBeInTheDocument();
    await userEvent.click(btn);
    expect(handleClick).not.toHaveBeenCalled();
  });

  test('default type is button and click works when not busy', async () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Press</Button>);
    const btn = screen.getByRole('button', { name: /press/i });
    expect(btn).toHaveAttribute('type', 'button');
    await userEvent.click(btn);
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  test('merges a caller className with the component classes', () => {
    render(
      <Button className="extra" variant="danger">
        Slett
      </Button>
    );
    const btn = screen.getByRole('button', { name: /slett/i });
    expect(btn.className).toContain('extra');
    expect(btn.className).toMatch(/danger/);
    expect(btn.className).toMatch(/button/);
  });
});

describe('Field', () => {
  test('label is associated with input and error is linked', () => {
    render(<Field label="Navn" error="Obligatorisk" />);
    const input = screen.getByLabelText('Navn');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const err = screen.getByText('Obligatorisk');
    expect(err).toHaveAttribute('id', `${input.id}-error`);
    expect(input).toHaveAttribute('aria-describedby', err.id);
  });

  test('without error there is no aria-invalid', () => {
    render(<Field label="E-post" />);
    const input = screen.getByLabelText('E-post');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });
});

describe('Page', () => {
  test('renders title, sets document.title and back link', () => {
    render(
      <MemoryRouter>
        <Page title="Testside" backTo="/home">
          <div>Innhold</div>
        </Page>
      </MemoryRouter>
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Testside' })
    ).toBeInTheDocument();
    expect(document.title).toBe(`Testside · ${CHOIR_NAME}`);
    const backLink = screen.getByRole('link', { name: 'Tilbake' });
    expect(backLink).toHaveAttribute('href', '/home');
  });

  test('renders choir logo link in header', () => {
    const { container } = render(
      <MemoryRouter>
        <Page title="Testside">
          <div>Innhold</div>
        </Page>
      </MemoryRouter>
    );
    const homeLink = screen.getByRole('link', { name: CHOIR_NAME });
    expect(homeLink).toHaveAttribute('href', '/');
    // The logo has alt="" (decorative), so its role is presentation and
    // getByRole('img') cannot find it. Query the element directly.
    const img = container.querySelector('img') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('alt', '');
    expect(homeLink).toContainElement(img as HTMLImageElement);
  });
});

describe('ErrorMessage', () => {
  test('renders alert and retry button calls onRetry', async () => {
    const onRetry = vi.fn();
    render(<ErrorMessage message="Oops" onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Oops');
    await userEvent.click(screen.getByRole('button', { name: /prøv igjen/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('EmptyState', () => {
  test('is compact only when asked, for sections among others', () => {
    const { rerender } = render(<EmptyState text="Ingenting her" />);
    const box = () => screen.getByText('Ingenting her').parentElement!;
    expect(box().className).toMatch(/emptyState/);
    expect(box().className).not.toMatch(/Compact/);
    rerender(<EmptyState compact text="Ingenting her" />);
    expect(box().className).toMatch(/emptyStateCompact/);
  });
});
