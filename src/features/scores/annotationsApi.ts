import type { AnnotationData, Group, Profile, ScoreAnnotation } from '../../types/db';
import { getSupabase } from '../../lib/supabase';

async function currentUserId(): Promise<string> {
  const { data } = await getSupabase().auth.getUser();
  const id = data.user?.id;
  if (!id) {
    throw new Error('Not signed in');
  }
  return id;
}

/**
 * All annotation rows for a file that RLS allows the caller to see
 * (own rows and rows shared with the caller's groups).
 */
export async function listForFile(fileId: string): Promise<ScoreAnnotation[]> {
  const { data, error } = await getSupabase()
    .from('score_annotations')
    .select('*')
    .eq('file_id', fileId);

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ScoreAnnotation[];
}

/**
 * Save the caller's layer for one page. groupId null means private.
 */
export async function saveLayer(
  fileId: string,
  page: number,
  groupId: string | null,
  data: AnnotationData
): Promise<void> {
  const authorId = await currentUserId();

  const { error } = await getSupabase()
    .from('score_annotations')
    .upsert(
      {
        file_id: fileId,
        page,
        author_id: authorId,
        group_id: groupId,
        data,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'file_id,page,author_id,group_id' }
    );

  if (error) {
    throw new Error(error.message);
  }
}

async function isMember(group: Group, profile: Profile): Promise<boolean> {
  switch (group.kind) {
    case 'all':
      return true;
    case 'admins':
      return profile.role === 'admin';
    case 'voice':
      return group.voice_part !== null && group.voice_part === profile.voice_part;
    case 'custom': {
      const { data, error } = await getSupabase().rpc('in_group', { g: group.id });
      if (error) {
        throw new Error(error.message);
      }
      return data === true;
    }
    default:
      return false;
  }
}

/**
 * Groups the caller belongs to, in the order they were read.
 */
export async function myGroups(): Promise<Group[]> {
  const uid = await currentUserId();

  const profileResult = await getSupabase().from('profiles').select('*').eq('id', uid).single();
  if (profileResult.error) {
    throw new Error(profileResult.error.message);
  }
  const profile = profileResult.data as Profile;

  const groupsResult = await getSupabase().from('groups').select('*');
  if (groupsResult.error) {
    throw new Error(groupsResult.error.message);
  }
  const groups = (groupsResult.data ?? []) as Group[];

  const flags = await Promise.all(groups.map((group) => isMember(group, profile)));
  return groups.filter((_, i) => flags[i] === true);
}
