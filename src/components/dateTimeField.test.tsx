import '../i18n';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateField, TimeField } from './DateTimeField';

function Controlled({ kind, initial, onValue }: { kind: 'date' | 'time'; initial: string; onValue: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  const change = (next: string) => {
    setValue(next);
    onValue(next);
  };
  return kind === 'date' ? (
    <DateField label="Dato" value={value} onChange={change} />
  ) : (
    <TimeField label="Tid" value={value} onChange={change} />
  );
}

describe('DateField', () => {
  it('shows the day first and gives the parent yyyy-mm-dd', async () => {
    const onValue = vi.fn();
    render(<Controlled kind="date" initial="2026-12-24" onValue={onValue} />);
    const input = screen.getByLabelText('Dato');
    expect(input).toHaveValue('24.12.2026');

    await userEvent.clear(input);
    await userEvent.type(input, '010227');
    expect(onValue).toHaveBeenLastCalledWith('2027-02-01');
    await userEvent.tab();
    expect(input).toHaveValue('01.02.2027');
  });

  it('explains a date it cannot read once the field is left, and gives the parent nothing', async () => {
    const onValue = vi.fn();
    render(<Controlled kind="date" initial="" onValue={onValue} />);
    const input = screen.getByLabelText('Dato');
    await userEvent.type(input, '31.02.2026');
    await userEvent.tab();
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('31.02.2026');
    expect(input).toHaveAccessibleDescription('Skriv datoen som dd.mm.åååå.');
  });

  it('offers a calendar button', () => {
    render(<Controlled kind="date" initial="" onValue={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Åpne kalender' })).toBeInTheDocument();
  });
});

describe('TimeField', () => {
  it('reads a 24-hour time and never shows AM or PM', async () => {
    const onValue = vi.fn();
    render(<Controlled kind="time" initial="" onValue={onValue} />);
    const input = screen.getByLabelText('Tid');
    await userEvent.type(input, '1930');
    expect(onValue).toHaveBeenLastCalledWith('19:30');
    await userEvent.tab();
    expect(input).toHaveValue('19:30');

    await userEvent.clear(input);
    await userEvent.type(input, '7:30 PM');
    await userEvent.tab();
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(input).toHaveAccessibleDescription('Skriv klokkeslettet som tt:mm (00–23).');
  });
});
