import { supabase } from '../../lib/supabase';
import type { Profile } from '../../types/db';

export async function fetchOwnProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (error) {
    throw new Error(error.message);
  }
  return data as Profile;
}

export async function updateOwnProfile(userId: string, patch: Partial<Profile>): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function downloadMyData(userId: string): Promise<{
  profile: Profile;
  attendance: { event_id: string; response: string | null; comment: string | null; updated_at: string }[];
  annotations: { file_id: string; page: number; group_id: string | null; data: unknown; updated_at: string }[];
  messages: { group_id: string; body: string; created_at: string }[];
}> {
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  const { data: attendance } = await supabase
    .from('attendance')
    .select('event_id, response, comment, updated_at')
    .eq('user_id', userId);

  const { data: annotations } = await supabase
    .from('score_annotations')
    .select('file_id, page, group_id, data, updated_at')
    .eq('author_id', userId);


  const { data: messages } = await supabase
    .from('messages')
    .select('group_id, body, created_at')
    .eq('author_id', userId);

  return {
    profile: profile as Profile,
    attendance: (attendance ?? []) as { event_id: string; response: string | null; comment: string | null; updated_at: string }[],
    annotations: (annotations ?? []) as { file_id: string; page: number; group_id: string | null; data: unknown; updated_at: string }[],
    messages: (messages ?? []) as { group_id: string; body: string; created_at: string }[],
  };
}

export async function deleteAccount(accessToken: string): Promise<void> {
  const response = await fetch(import.meta.env.VITE_FILES_API_URL + '/account/delete', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Unknown error' }));
    throw new Error(error.message || 'Failed to delete account');
  }
}

async function calendarFeedRequest(
  accessToken: string,
  method: 'GET' | 'POST' | 'DELETE',
): Promise<{ enabled: boolean; url?: string }> {
  const apiUrl = import.meta.env.VITE_FILES_API_URL.replace(/\/$/, '');
  const path = method === 'GET' ? '/calendar-feed/status' : '/calendar-feed';
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const result = await response.json().catch(() => ({ error: 'Unknown error' })) as {
    enabled?: boolean;
    url?: string;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(result.error || 'Calendar subscription request failed');
  }
  return { enabled: result.enabled === true, url: result.url };
}

export async function calendarFeedStatus(accessToken: string): Promise<boolean> {
  const result = await calendarFeedRequest(accessToken, 'GET');
  return result.enabled;
}

export async function rotateCalendarFeed(accessToken: string): Promise<string> {
  const result = await calendarFeedRequest(accessToken, 'POST');
  if (!result.url) throw new Error('Calendar subscription URL was not returned');
  return result.url;
}

export async function revokeCalendarFeed(accessToken: string): Promise<void> {
  await calendarFeedRequest(accessToken, 'DELETE');
}
