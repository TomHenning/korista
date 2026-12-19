import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('./attendanceApi', () => ({
  getCurrentUserId: vi.fn(),
  getEventAttendance: vi.fn(),
  getResponseCounts: vi.fn(),
  getOwnResponse: vi.fn(),
  setOwnResponse: vi.fn(),
  saveAttendancePresent: vi.fn(),
  getAttendanceSummary: vi.fn(),
}));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ isEditor: true }),
}));

import { MemoryRouter } from 'react-router';
import {
  getAttendanceSummary,
  getCurrentUserId,
  getEventAttendance,
  getResponseCounts,
  getOwnResponse,
  setOwnResponse,
  saveAttendancePresent,
} from './attendanceApi';
import { presentPercent } from './attendanceStats';
import { toCsv } from './csv';
import AttendancePanel from './AttendancePanel';
import AttendanceReportPage from './AttendanceReportPage';

const fixture = [
  {
    userId: 'me',
    fullName: 'Mia',
    voicePart: 'B1' as const,
    response: null,
    comment: null,
    present: null,
  },
  {
    userId: 'ola',
    fullName: 'Ola',
    voicePart: 'T2' as const,
    response: 'yes' as const,
    comment: null,
    present: null,
  },
  {
    userId: 'per',
    fullName: 'Per',
    voicePart: 'B2' as const,
    response: 'no' as const,
    comment: null,
    present: true,
  },
];

function renderPanel(isEditor: boolean) {
  return render(<AttendancePanel eventId="ev1" isEditor={isEditor} />);
}

describe('AttendancePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCurrentUserId).mockResolvedValue('me');
    vi.mocked(getEventAttendance).mockResolvedValue(fixture);
    vi.mocked(getResponseCounts).mockResolvedValue([{ voicePart: null, yes: 1, no: 1, maybe: 0, none: 1 }]);
    vi.mocked(getOwnResponse).mockResolvedValue({ response: null, comment: null });
    vi.mocked(setOwnResponse).mockResolvedValue(undefined);
    vi.mocked(saveAttendancePresent).mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  test('non-editor response upsert calls setOwnResponse with yes', async () => {
    renderPanel(false);

    await screen.findByRole('button', { name: 'Kommer' });
    await userEvent.click(screen.getByRole('button', { name: 'Kommer' }));

    await waitFor(() => {
      expect(setOwnResponse).toHaveBeenCalledWith('ev1', 'me', 'yes', null);
    });
  });

  test('editor defaults in recording mode and saves all present values', async () => {
    renderPanel(true);

    await screen.findByRole('button', { name: 'Registrer fremmøte' });
    await userEvent.click(screen.getByRole('button', { name: 'Registrer fremmøte' }));

    expect(screen.getByLabelText('Til stede: Ola')).toBeChecked();
    expect(screen.getByLabelText('Til stede: Mia')).not.toBeChecked();
    expect(screen.getByLabelText('Til stede: Per')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Lagre fremmøte' }));

    await waitFor(() => {
      expect(saveAttendancePresent).toHaveBeenCalledWith('ev1', [
        { userId: 'me', present: false },
        { userId: 'ola', present: true },
        { userId: 'per', present: true },
      ]);
    });
  });

  test('non-editor does not see the recording button', async () => {
    renderPanel(false);

    await screen.findByRole('button', { name: 'Kommer' });

    expect(screen.queryByRole('button', { name: 'Registrer fremmøte' })).not.toBeInTheDocument();
  });

  test('the overview counts per voice part and names nobody', async () => {
    renderPanel(true);

    // Three voice parts of one member each: pooled into one row, so no answer can be traced.
    const overview = await screen.findByRole('list', { name: 'Oversikt' });
    expect(overview.querySelectorAll('li')).toHaveLength(1);
    expect(within(overview).getByText('Øvrige')).toBeInTheDocument();
    expect(within(overview).getByText(/1 kommer ikke · 1 svarte ikke/)).toBeInTheDocument();
    for (const name of ['Mia', 'Ola', 'Per']) expect(screen.queryByText(name)).not.toBeInTheDocument();
  });

  test('editors see names only in the recording list', async () => {
    const user = userEvent.setup();
    renderPanel(true);
    await user.click(await screen.findByRole('button', { name: 'Registrer fremmøte' }));
    expect(screen.getByRole('checkbox', { name: 'Til stede: Ola' })).toBeInTheDocument();
  });

  test('as a member the overview comes from the response counts and attendance is not loaded', async () => {
    vi.mocked(getResponseCounts).mockResolvedValueOnce([{ voicePart: 'T1', yes: 2, no: 0, maybe: 1, none: 0 }]);
    renderPanel(false);

    const overview = await screen.findByRole('list', { name: 'Oversikt' });
    const rows = within(overview).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('1. tenor');
    expect(rows[0]).toHaveTextContent('2 kommer');
    expect(rows[0]).toHaveTextContent('1 kanskje');
    expect(getEventAttendance).not.toHaveBeenCalled();
    expect(getResponseCounts).toHaveBeenCalledWith('ev1');
  });

  test('answering refreshes the response counts', async () => {
    renderPanel(false);

    await screen.findByRole('button', { name: 'Kommer' });
    await userEvent.click(screen.getByRole('button', { name: 'Kommer' }));

    await waitFor(() => {
      expect(setOwnResponse).toHaveBeenCalledWith('ev1', 'me', 'yes', null);
      expect(getResponseCounts).toHaveBeenCalledTimes(2);
    });
  });
});

describe('AttendanceReportPage', () => {
  afterEach(cleanup);

  test('shows attendance per voice part and for the whole choir, without names', async () => {
    const row = (fullName: string, voicePart: 'T1' | 'B1', present: number) => ({
      userId: fullName, fullName, voicePart, events: 4, present, absent: 4 - present, respondedYes: 4,
    });
    vi.mocked(getAttendanceSummary).mockResolvedValue([
      row('Ola', 'T1', 4), row('Kari', 'T1', 2), row('Nils', 'T1', 0),
      row('Per', 'B1', 1), row('Lise', 'B1', 3), row('Jon', 'B1', 2),
    ]);
    render(
      <MemoryRouter>
        <AttendanceReportPage />
      </MemoryRouter>
    );

    const total = await screen.findByRole('row', { name: /Hele koret/ });
    expect(total).toHaveTextContent('6');
    expect(total).toHaveTextContent('50%');
    expect(screen.getByRole('row', { name: /1\. tenor/ })).toHaveTextContent('50%');
    expect(screen.getByRole('row', { name: /1\. bass/ })).toHaveTextContent('50%');
    expect(screen.queryByRole('row', { name: /Øvrige/ })).not.toBeInTheDocument();
    for (const name of ['Ola', 'Kari', 'Per']) expect(screen.queryByText(name)).not.toBeInTheDocument();
  });

  test('pools voice parts with fewer than three members under Øvrige', async () => {
    const row = (fullName: string, voicePart: 'T1' | 'B1' | null, present: number) => ({
      userId: fullName, fullName, voicePart, events: 4, present, absent: 4 - present, respondedYes: 4,
    });
    vi.mocked(getAttendanceSummary).mockResolvedValue([
      row('Ola', 'T1', 4), row('Kari', 'T1', 2), row('Nils', 'T1', 0),
      row('Per', 'B1', 1), row('Lise', 'B1', 3), row('New', null, 4),
    ]);
    render(
      <MemoryRouter>
        <AttendanceReportPage />
      </MemoryRouter>
    );

    const others = await screen.findByRole('row', { name: /Øvrige/ });
    expect(others).toHaveTextContent('3');
    expect(screen.queryByRole('row', { name: /1\. bass/ })).not.toBeInTheDocument();
    expect(screen.getByText(/slått sammen under «Øvrige»/)).toBeInTheDocument();
  });
});

describe('presentPercent', () => {
  test('presentPercent(2, 3) is 67', () => {
    expect(presentPercent(2, 3)).toBe(67);
  });

  test('presentPercent(0, 0) is 0', () => {
    expect(presentPercent(0, 0)).toBe(0);
  });

  test('presentPercent(3, 3) is 100', () => {
    expect(presentPercent(3, 3)).toBe(100);
  });
});

describe('toCsv', () => {
  test('escapes quotes and semicolons, maps null to empty, adds BOM and CRLF', () => {
    const result = toCsv(['Navn', 'Stemme'], [['Ola "Kål"; Jr', 'T2'], [null, 5]]);
    expect(result).toBe('\uFEFFNavn;Stemme\r\n"Ola ""Kål""; Jr";T2\r\n;5');
    expect(result.startsWith('\uFEFF')).toBe(true);
  });

  test('turns text that a spreadsheet would run as a formula into plain text', () => {
    const result = toCsv(['Navn'], [['=HYPERLINK("https://x.example","Klikk")'], ['+47 900'], ['-1'], ['@SUM(A1)'], [-3]]);
    const cells = result.replace('\uFEFF', '').split('\r\n').slice(1);
    expect(cells).toEqual([
      `"'=HYPERLINK(""https://x.example"",""Klikk"")"`,
      "'+47 900",
      "'-1",
      "'@SUM(A1)",
      '-3',
    ]);
  });

  test('also guards formulas after leading whitespace, and pipes', () => {
    const result = toCsv(['Navn'], [[' =1+1'], ['|cmd'], ['\t=1'], ['a=b'], ['  plain']]);
    const cells = result.replace('\uFEFF', '').split('\r\n').slice(1);
    expect(cells).toEqual(["' =1+1", "'|cmd", "'\t=1", 'a=b', '  plain']);
  });

  test('does not quote plain fields', () => {
    const result = toCsv(['a'], [['b']]);
    expect(result).toBe('\uFEFFa\r\nb');
  });
});
