import { supabase } from '../../lib/supabase';
import type { Event, EventInsert, AttendanceResponse } from '../../types/db';

export async function listEvents(from: string, includePast: boolean): Promise<Event[]> {
  let query = supabase
    .from('events')
    .select('*')
    .order('starts_at', { ascending: true });

  if (!includePast) {
    query = query.gte('starts_at', from);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`Failed to load events: ${error.message}`);
  }

  return data ?? [];
}

/** An event with the set list and practice list it uses, if any. */
export type EventDetail = Event & { setlist?: { name: string } | null; practiceList?: { id: string; name: string } | null };

export async function getEvent(id: string): Promise<EventDetail | null> {
  const { data, error } = await supabase
    .from('events')
    .select('*, setlist:setlists(name), practiceList:practice_lists(id, name)')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load event: ${error.message}`);
  }

  return data;
}

export async function createEvents(rows: EventInsert[]): Promise<Event[]> {
  const { data, error } = await supabase
    .from('events')
    .insert(rows)
    .select();

  if (error) {
    throw new Error(`Failed to create events: ${error.message}`);
  }

  return data ?? [];
}

export async function updateEvent(id: string, patch: Partial<EventInsert>): Promise<void> {
  const { error } = await supabase
    .from('events')
    .update(patch)
    .eq('id', id);

  if (error) {
    throw new Error(`Failed to update event: ${error.message}`);
  }
}

export async function deleteEvent(id: string): Promise<void> {
  const { error } = await supabase
    .from('events')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(`Failed to delete event: ${error.message}`);
  }
}

/** Changes several events in one update, e.g. their kind or whether attendance is on. */
export async function updateEvents(ids: string[], patch: Partial<EventInsert>): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from('events').update(patch).in('id', ids);
  if (error) {
    throw new Error(`Failed to update events: ${error.message}`);
  }
}

/** Deletes several events in one call; their attendance answers go with them (ON DELETE CASCADE). */
export async function deleteEvents(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await supabase.from('events').delete().in('id', ids);
  if (error) {
    throw new Error(`Failed to delete events: ${error.message}`);
  }
}

export async function myResponses(eventIds: string[]): Promise<Record<string, AttendanceResponse>> {
  if (eventIds.length === 0) {
    return {};
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return {};
  }

  const { data, error } = await supabase
    .from('attendance')
    .select('event_id, response')
    .eq('user_id', user.id)
    .in('event_id', eventIds)
    .not('response', 'is', null);

  if (error) {
    throw new Error(`Failed to load attendance responses: ${error.message}`);
  }

  const result: Record<string, AttendanceResponse> = {};
  for (const row of data ?? []) {
    result[row.event_id] = row.response;
  }
  return result;
}
