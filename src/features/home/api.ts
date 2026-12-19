import { supabase } from '../../lib/supabase';
import type { AttendanceResponse } from '../../types/db';
import { setOwnResponse as calendarSetOwnResponse } from '../calendar/attendanceApi';

export interface HomeEvent {
  id: string;
  title: string;
  kind: string;
  starts_at: string;
  location: string | null;
  myResponse: AttendanceResponse | null;
}

export interface HomePoll {
  id: string;
  question: string;
}

export type HomePracticeList = {
  id: string;
  name: string;
  songs: { id: string; title: string }[];
};

export async function fetchUpcomingEvents(userId: string, limit = 3): Promise<HomeEvent[]> {
  const now = new Date().toISOString();

  const { data: events, error: eventsError } = await supabase
    .from('events')
    .select('id, title, kind, starts_at, location')
    .gte('starts_at', now)
    .order('starts_at', { ascending: true })
    .limit(limit);

  if (eventsError) {
    throw new Error(`Failed to load events: ${eventsError.message}`);
  }

  if (!events || events.length === 0) {
    return [];
  }

  const eventIds = events.map((e) => e.id);

  const { data: attendance, error: attendanceError } = await supabase
    .from('attendance')
    .select('event_id, response')
    .eq('user_id', userId)
    .in('event_id', eventIds);

  if (attendanceError) {
    throw new Error(`Failed to load attendance: ${attendanceError.message}`);
  }

  const responseMap = new Map<string, AttendanceResponse | null>();
  for (const row of attendance ?? []) {
    responseMap.set(row.event_id, row.response);
  }

  return events.map((event) => ({
    id: event.id,
    title: event.title,
    kind: event.kind,
    starts_at: event.starts_at,
    location: event.location,
    myResponse: responseMap.get(event.id) ?? null,
  }));
}

export async function fetchOpenPolls(userId: string): Promise<HomePoll[]> {
  const now = new Date().toISOString();

  const { data: polls, error: pollsError } = await supabase
    .from('polls')
    .select('id, question, closes_at, created_at')
    .or(`closes_at.is.null,closes_at.gt.${now}`)
    .order('created_at', { ascending: false });

  if (pollsError) {
    throw new Error(`Failed to load polls: ${pollsError.message}`);
  }

  if (!polls || polls.length === 0) {
    return [];
  }

  const pollIds = polls.map((p) => p.id);

  const { data: votes, error: votesError } = await supabase
    .from('poll_votes')
    .select('poll_id')
    .eq('user_id', userId)
    .in('poll_id', pollIds);

  if (votesError) {
    throw new Error(`Failed to load poll votes: ${votesError.message}`);
  }

  const votedPollIds = new Set((votes ?? []).map((v) => v.poll_id));

  return polls
    .filter((poll) => !votedPollIds.has(poll.id))
    .map((poll) => ({
      id: poll.id,
      question: poll.question,
    }));
}

export async function fetchPendingMemberCount(): Promise<number> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');

  if (error) {
    throw new Error(`Failed to load pending member count: ${error.message}`);
  }

  return count ?? 0;
}

export async function setMyResponse(
  eventId: string,
  response: AttendanceResponse
): Promise<void> {
  const userId = await (async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      throw new Error(`Failed to get current user: ${error.message}`);
    }
    if (!data.user) {
      throw new Error('No user logged in');
    }
    return data.user.id;
  })();

  await calendarSetOwnResponse(eventId, userId, response, null);
}

type CurrentPracticeListRow = {
  id: string;
  name: string;
  practice_list_songs: { position: number; songs: { id: string; title: string } | null }[] | null;
};

/** The current practice list with its songs in order, or null when none is current. */
export async function fetchCurrentPracticeList(): Promise<HomePracticeList | null> {
  const { data, error } = await supabase
    .from('practice_lists')
    .select('id, name, practice_list_songs(position, songs(id, title))')
    .eq('is_current', true)
    .maybeSingle();

  if (error) throw new Error('Failed to load practice list');
  if (!data) return null;

  // A song is a many-to-one join, so it comes as one row, not the list the generated type says.
  const row = data as unknown as CurrentPracticeListRow;
  const songs = [...(row.practice_list_songs ?? [])]
    .sort((a, b) => a.position - b.position)
    .flatMap((item) => (item.songs ? [{ id: item.songs.id, title: item.songs.title }] : []));
  return { id: row.id, name: row.name, songs };
}
