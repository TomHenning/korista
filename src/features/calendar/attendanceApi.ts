import { supabase } from '../../lib/supabase';
import type { AttendanceResponse, VoicePart } from '../../types/db';

export type { AttendanceResponse, VoicePart };

export interface AttendanceEntry {
  userId: string;
  fullName: string;
  voicePart: VoicePart | null;
  response: AttendanceResponse | null;
  comment: string | null;
  present: boolean | null;
}

export interface SummaryRow {
  userId: string;
  fullName: string;
  voicePart: VoicePart | null;
  events: number;
  present: number;
  absent: number;
  respondedYes: number;
}

export interface VoiceCount {
  voicePart: VoicePart | null;
  yes: number;
  no: number;
  maybe: number;
  none: number;
}

export async function getCurrentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    throw new Error(`Failed to get current user: ${error.message}`);
  }
  if (!data.user) {
    throw new Error('No user logged in');
  }
  return data.user.id;
}

export async function getEventAttendance(eventId: string): Promise<AttendanceEntry[]> {
  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, full_name, voice_part')
    .eq('status', 'active')
    .order('full_name');

  if (profilesError) {
    throw new Error(`Failed to load profiles: ${profilesError.message}`);
  }

  const { data: responses, error: responsesError } = await supabase
    .from('attendance')
    .select('user_id, response, comment, present')
    .eq('event_id', eventId);

  if (responsesError) {
    throw new Error(`Failed to load attendance: ${responsesError.message}`);
  }

  const responseMap = new Map<string, { response: AttendanceResponse | null; comment: string | null; present: boolean | null }>();
  for (const row of responses ?? []) {
    responseMap.set(row.user_id, {
      response: row.response,
      comment: row.comment,
      present: row.present,
    });
  }

  const result: AttendanceEntry[] = [];
  for (const profile of profiles ?? []) {
    const resp = responseMap.get(profile.id);
    result.push({
      userId: profile.id,
      fullName: profile.full_name,
      voicePart: profile.voice_part,
      response: resp?.response ?? null,
      comment: resp?.comment ?? null,
      present: resp?.present ?? null,
    });
  }

  return result;
}

export async function getResponseCounts(eventId: string): Promise<VoiceCount[]> {
  const { data, error } = await supabase.rpc('event_response_counts', {
    p_event_id: eventId,
  });

  if (error) {
    throw new Error(`Failed to load response counts: ${error.message}`);
  }

  return (data ?? []).map((row: { voice_part: VoicePart | null; yes: number; no: number; maybe: number; unanswered: number }) => ({
    voicePart: row.voice_part,
    yes: row.yes,
    no: row.no,
    maybe: row.maybe,
    none: row.unanswered,
  }));
}

export async function getOwnResponse(
  eventId: string,
  userId: string
): Promise<{ response: AttendanceResponse | null; comment: string | null } | null> {
  const { data, error } = await supabase
    .from('attendance')
    .select('response, comment')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load own response: ${error.message}`);
  }

  if (!data) {
    return null;
  }

  return {
    response: data.response,
    comment: data.comment,
  };
}

export async function setOwnResponse(
  eventId: string,
  userId: string,
  response: AttendanceResponse,
  comment: string | null
): Promise<void> {
  const { error } = await supabase
    .from('attendance')
    .upsert(
      { event_id: eventId, user_id: userId, response, comment },
      { onConflict: 'event_id,user_id' }
    );

  if (error) {
    throw new Error(`Failed to save attendance response: ${error.message}`);
  }
}

export async function saveAttendancePresent(
  eventId: string,
  entries: { userId: string; present: boolean }[]
): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  const rows = entries.map((e) => ({ event_id: eventId, user_id: e.userId, present: e.present }));
  const { error } = await supabase.from('attendance').upsert(rows, { onConflict: 'event_id,user_id' });

  if (error) {
    throw new Error(`Failed to save attendance present: ${error.message}`);
  }
}

export async function getAttendanceSummary(
  fromDate: string,
  toDate: string
): Promise<SummaryRow[]> {
  const { data, error } = await supabase.rpc('attendance_summary', {
    from_date: fromDate,
    to_date: toDate,
  });

  if (error) {
    throw new Error(`Failed to load attendance summary: ${error.message}`);
  }

  return (data ?? []).map((row: { user_id: string; full_name: string; voice_part: VoicePart | null; events: number; present: number; absent: number; responded_yes: number }) => ({
    userId: row.user_id,
    fullName: row.full_name,
    voicePart: row.voice_part,
    events: row.events,
    present: row.present,
    absent: row.absent,
    respondedYes: row.responded_yes,
  }));
}
