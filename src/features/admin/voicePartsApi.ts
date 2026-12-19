import { getSupabase } from '../../lib/supabase';
import type { VoiceColor, VoicePartDef } from '../../types/db';

export { fetchVoiceParts } from '../../lib/voiceParts';

/** Number of members (any status) per voice part code. */
export async function countMembersByPart(): Promise<Record<string, number>> {
  const { data, error } = await getSupabase().from('profiles').select('voice_part').not('voice_part', 'is', null);
  if (error) throw new Error(error.message);
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { voice_part: string }[]) {
    counts[row.voice_part] = (counts[row.voice_part] ?? 0) + 1;
  }
  return counts;
}

/** Adds parts; the database adds a voice group for each. */
export async function addVoiceParts(parts: VoicePartDef[]): Promise<void> {
  if (parts.length === 0) return;
  const { error } = await getSupabase().from('voice_parts').insert(parts);
  if (error) throw new Error(error.code === '23505' ? 'duplicate_code' : error.message);
}

export type VoicePartChange = { name_nb: string; name_en: string; color: VoiceColor };

export async function updateVoicePart(code: string, change: VoicePartChange): Promise<void> {
  const { error } = await getSupabase().from('voice_parts').update(change).eq('code', code);
  if (error) throw new Error(error.message);
}

export async function setVoicePartSort(code: string, sort: number): Promise<void> {
  const { error } = await getSupabase().from('voice_parts').update({ sort }).eq('code', code);
  if (error) throw new Error(error.message);
}

/** Deletes a part with its voice group (and the group's messages). Fails while members have it. */
export async function deleteVoicePart(code: string): Promise<void> {
  const { error } = await getSupabase().from('voice_parts').delete().eq('code', code);
  if (error) throw new Error(error.code === '23503' ? 'in_use' : error.message);
}

export type PresetId = 'TTBB' | 'SSAA' | 'SATB';

export const PRESETS: Record<PresetId, Omit<VoicePartDef, 'sort'>[]> = {
  TTBB: [
    { code: 'T1', name_nb: '1. tenor', name_en: '1st tenor' },
    { code: 'T2', name_nb: '2. tenor', name_en: '2nd tenor' },
    { code: 'B1', name_nb: '1. bass', name_en: '1st bass' },
    { code: 'B2', name_nb: '2. bass', name_en: '2nd bass' },
  ],
  SSAA: [
    { code: 'S1', name_nb: '1. sopran', name_en: '1st soprano' },
    { code: 'S2', name_nb: '2. sopran', name_en: '2nd soprano' },
    { code: 'A1', name_nb: '1. alt', name_en: '1st alto' },
    { code: 'A2', name_nb: '2. alt', name_en: '2nd alto' },
  ],
  SATB: [
    { code: 'S', name_nb: 'Sopran', name_en: 'Soprano' },
    { code: 'A', name_nb: 'Alt', name_en: 'Alto' },
    { code: 'T', name_nb: 'Tenor', name_en: 'Tenor' },
    { code: 'B', name_nb: 'Bass', name_en: 'Bass' },
  ],
};

/** The preset's parts that are missing, numbered after the existing ones. Nothing is removed. */
export function missingFromPreset(existing: VoicePartDef[], preset: PresetId): VoicePartDef[] {
  const have = new Set(existing.map((p) => p.code));
  let next = existing.reduce((max, p) => Math.max(max, p.sort), 0);
  return PRESETS[preset]
    .filter((p) => !have.has(p.code))
    .map((p) => ({ ...p, sort: (next += 10) }));
}

/** Codes are 1–6 capital letters or digits, starting with a letter (as the database requires). */
export function normaliseVoiceCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return /^[A-Z][A-Z0-9]{0,5}$/.test(code) ? code : null;
}
