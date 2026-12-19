import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoicePartDef } from '../../types/db';
import { missingFromPreset, normaliseVoiceCode } from './voicePartsApi';
import { groupByVoice, groupForPrivacy, summarizeByVoice } from '../calendar/attendanceStats';

const api = vi.hoisted(() => ({
  parts: [] as VoicePartDef[],
  counts: {} as Record<string, number>,
  addVoiceParts: vi.fn(),
  updateVoicePart: vi.fn(),
  setVoicePartSort: vi.fn(),
  deleteVoicePart: vi.fn(),
}));

vi.mock('./voicePartsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./voicePartsApi')>()),
  fetchVoiceParts: vi.fn(async () => api.parts),
  countMembersByPart: vi.fn(async () => api.counts),
  addVoiceParts: api.addVoiceParts,
  updateVoicePart: api.updateVoicePart,
  setVoicePartSort: api.setVoicePartSort,
  deleteVoicePart: api.deleteVoicePart,
}));

import VoicePartsPage from './VoicePartsPage';

const TTBB: VoicePartDef[] = [
  { code: 'T1', name_nb: '1. tenor', name_en: '1st tenor', sort: 10 },
  { code: 'T2', name_nb: '2. tenor', name_en: '2nd tenor', sort: 20 },
  { code: 'B1', name_nb: '1. bass', name_en: '1st bass', sort: 30 },
  { code: 'B2', name_nb: '2. bass', name_en: '2nd bass', sort: 40 },
];

function renderPage() {
  return render(
    <MemoryRouter>
      <VoicePartsPage />
    </MemoryRouter>
  );
}

describe('voice part helpers', () => {
  it('normalises codes and refuses bad ones', () => {
    expect(normaliseVoiceCode(' s1 ')).toBe('S1');
    expect(normaliseVoiceCode('1S')).toBeNull();
    expect(normaliseVoiceCode('SOPRAN1')).toBeNull();
    expect(normaliseVoiceCode('')).toBeNull();
  });

  it('a preset adds only the missing parts, after the existing ones', () => {
    expect(missingFromPreset(TTBB, 'TTBB')).toEqual([]);
    const ssaa = missingFromPreset(TTBB, 'SSAA');
    expect(ssaa.map((p) => p.code)).toEqual(['S1', 'S2', 'A1', 'A2']);
    expect(ssaa.map((p) => p.sort)).toEqual([50, 60, 70, 80]);
  });

  it('attendance groups follow the given order and never drop unknown parts', () => {
    const e = (voicePart: string | null) => ({ userId: voicePart ?? 'x', fullName: 'N', voicePart, response: null }) as never;
    const groups = groupByVoice([e('A'), e('S'), e(null), e('Z9')], ['S', 'A']);
    expect(groups.map((g) => g.voicePart)).toEqual(['S', 'A', 'Z9', null]);
  });

  it('the report adds up per voice part in the choir order, not the alphabet', () => {
    const row = (voicePart: string, present: number) => ({ userId: voicePart + present, fullName: 'N', voicePart, events: 4, present, absent: 0, respondedYes: 1 });
    // min 1: this test is about order and sums, not about pooling small groups
    const { parts, total } = summarizeByVoice([row('B', 1), row('A', 2), row('S', 3), row('A', 4)] as never, ['S', 'A', 'T', 'B'], 1);
    expect(parts.map((p) => p.voicePart)).toEqual(['S', 'A', 'B']);
    expect(parts[1]).toEqual({ voicePart: 'A', members: 2, possible: 8, present: 6, respondedYes: 2 });
    expect(total).toMatchObject({ members: 4, possible: 16, present: 10 });
  });

  it('pools small voice parts and members without one under others, never fewer than three', () => {
    const e = (voicePart: string | null, n: number) =>
      Array.from({ length: n }, (_, i) => ({ userId: `${voicePart}${i}`, voicePart })) as never[];
    const keys = (items: never[]) =>
      groupForPrivacy(items, ['T1', 'T2', 'B1', 'B2']).map((g) => [g.voicePart, g.entries.length]);

    expect(keys([...e('T1', 5), ...e('T2', 4), ...e('B1', 2), ...e(null, 1)])).toEqual([['T1', 5], ['T2', 4], [null, 3]]);
    // One member without a part would stand alone, so the smallest voice part joins them.
    expect(keys([...e('T1', 5), ...e('T2', 4), ...e(null, 1)])).toEqual([['T1', 5], [null, 5]]);
    expect(keys([...e('T1', 3), ...e('B1', 3)])).toEqual([['T1', 3], ['B1', 3]]);
  });
});

describe('VoicePartsPage', () => {
  beforeEach(() => {
    api.parts = TTBB;
    api.counts = { T1: 3 };
    vi.clearAllMocks();
  });

  it('lists the parts with member counts', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Stemmer i koret' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('1. tenor');
    expect(items[0]).toHaveTextContent('3 medlemmer');
    expect(items[1]).toHaveTextContent('0 medlemmer');
  });

  it('adds a part with a normalised code after the last one', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.type(screen.getByLabelText('Kode (f.eks. S1)'), 's1');
    await user.type(screen.getByLabelText('Navn (norsk)'), '1. sopran');
    await user.type(screen.getByLabelText('Navn (engelsk)'), '1st soprano');
    await user.click(screen.getByRole('button', { name: 'Legg til stemme' }));
    expect(api.addVoiceParts).toHaveBeenCalledWith([
      { code: 'S1', name_nb: '1. sopran', name_en: '1st soprano', sort: 50 },
    ]);
  });

  it('refuses an invalid code without calling the server', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.type(screen.getByLabelText('Kode (f.eks. S1)'), '9X');
    await user.type(screen.getByLabelText('Navn (norsk)'), 'X');
    await user.type(screen.getByLabelText('Navn (engelsk)'), 'X');
    await user.click(screen.getByRole('button', { name: 'Legg til stemme' }));
    expect(screen.getByText('Bruk 1–6 store bokstaver eller tall, og start med en bokstav.')).toBeInTheDocument();
    expect(api.addVoiceParts).not.toHaveBeenCalled();
  });

  it('adds the missing parts of a preset', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.click(screen.getByRole('button', { name: 'SATB' }));
    expect(api.addVoiceParts).toHaveBeenCalledTimes(1);
    expect(api.addVoiceParts.mock.calls[0][0].map((p: VoicePartDef) => p.code)).toEqual(['S', 'A', 'T', 'B']);
  });

  it('does not offer to delete a part that members have', async () => {
    const user = userEvent.setup();
    renderPage();
    const list = await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.click(within(within(list).getAllByRole('listitem')[0]).getByRole('button', { name: 'Slett' }));
    expect(screen.getByText(/3 medlemmer har denne stemmen/)).toBeInTheDocument();
    expect(api.deleteVoicePart).not.toHaveBeenCalled();
  });

  it('deletes an unused part after confirming', async () => {
    const user = userEvent.setup();
    renderPage();
    const list = await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.click(within(within(list).getAllByRole('listitem')[1]).getByRole('button', { name: 'Slett' }));
    expect(screen.getByText(/meldingene i den blir også slettet/)).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Slett' }));
    await waitFor(() => expect(api.deleteVoicePart).toHaveBeenCalledWith('T2'));
  });

  it('renames a part and picks its colour in the lyrics', async () => {
    const user = userEvent.setup();
    renderPage();
    const list = await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.click(within(within(list).getAllByRole('listitem')[1]).getByRole('button', { name: 'Endre' }));
    const dialog = screen.getByRole('dialog');
    const colors = within(dialog).getByRole('group', { name: 'Farge i sangtekster' });
    expect(within(colors).getByRole('radio', { name: 'Rød' })).toBeChecked();
    await user.click(within(colors).getByRole('radio', { name: 'Blågrønn' }));
    await user.clear(within(dialog).getByLabelText('Navn (norsk)'));
    await user.type(within(dialog).getByLabelText('Navn (norsk)'), 'Andretenor');
    await user.click(within(dialog).getByRole('button', { name: 'Lagre' }));
    await waitFor(() =>
      expect(api.updateVoicePart).toHaveBeenCalledWith('T2', { name_nb: 'Andretenor', name_en: '2nd tenor', color: 'teal' })
    );
  });

  it('moves a part down by swapping positions', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('list', { name: 'Stemmer i koret' });
    await user.click(screen.getByRole('button', { name: 'Flytt 1. tenor ned' }));
    await waitFor(() => expect(api.setVoicePartSort).toHaveBeenCalledTimes(2));
    expect(api.setVoicePartSort).toHaveBeenCalledWith('T1', 20);
    expect(api.setVoicePartSort).toHaveBeenCalledWith('T2', 10);
    expect(screen.getByRole('button', { name: 'Flytt 1. tenor opp' })).toBeDisabled();
  });
});
