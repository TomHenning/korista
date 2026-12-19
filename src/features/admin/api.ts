import { getSupabase } from '../../lib/supabase';
import type {
  Profile,
  Group,
  InviteCode,
  VoicePart,
  Role,
  MemberStatus,
} from '../../types/db';

export type { MemberStatus };

export async function listMembers(): Promise<Profile[]> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('*')
    .order('full_name');
  if (error) {
    throw new Error(error.message);
  }
  return data as Profile[];
}

export async function approveMember(
  userId: string,
  voicePart: VoicePart | null,
  role: Role
): Promise<void> {
  const { error } = await getSupabase().rpc('approve_member', {
    user_id: userId,
    voice_part: voicePart,
    role,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateMember(
  userId: string,
  patch: { voice_part?: VoicePart | null; role?: Role; status?: MemberStatus }
): Promise<void> {
  const { error } = await getSupabase()
    .from('profiles')
    .update(patch)
    .eq('id', userId);
  if (error) {
    throw new Error(error.message);
  }
}

/** Turns down a pending sign-up by deleting the account (the Worker holds the key for that). */
export async function deletePendingMember(userId: string): Promise<void> {
  const { data } = await getSupabase().auth.getSession();
  const response = await fetch(`${import.meta.env.VITE_FILES_API_URL}/members/${userId}/delete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || response.statusText);
  }
}

export async function listInviteCodes(): Promise<InviteCode[]> {
  const { data, error } = await getSupabase()
    .from('invite_codes')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return data as InviteCode[];
}

export async function createInviteCode(input: {
  code: string;
  voice_part: VoicePart | null;
  role: Role;
  expires_at: string | null;
  max_uses: number | null;
}): Promise<InviteCode> {
  const { data, error } = await getSupabase()
    .from('invite_codes')
    .insert(input)
    .select('*')
    .single();
  if (error) {
    throw new Error(error.message);
  }
  return data as InviteCode;
}

export async function deleteInviteCode(id: string): Promise<void> {
  const { error } = await getSupabase().from('invite_codes').delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function listGroups(): Promise<Group[]> {
  const { data, error } = await getSupabase()
    .from('groups')
    .select('*')
    .order('name_nb');
  if (error) {
    throw new Error(error.message);
  }
  return data as Group[];
}

export async function createCustomGroup(input: {
  slug: string;
  name_nb: string;
  name_en: string;
}): Promise<Group> {
  const { data, error } = await getSupabase()
    .from('groups')
    .insert({ ...input, kind: 'custom' })
    .select('*')
    .single();
  if (error) {
    throw new Error(error.message);
  }
  return data as Group;
}

export async function renameGroup(
  id: string,
  name_nb: string,
  name_en: string
): Promise<void> {
  const { error } = await getSupabase()
    .from('groups')
    .update({ name_nb, name_en })
    .eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteGroup(id: string): Promise<void> {
  const { error } = await getSupabase().from('groups').delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function listGroupMemberIds(groupId: string): Promise<string[]> {
  const { data, error } = await getSupabase()
    .from('group_members')
    .select('user_id')
    .eq('group_id', groupId);
  if (error) {
    throw new Error(error.message);
  }
  const rows = (data ?? []) as { user_id: string }[];
  return rows.map((row) => row.user_id);
}

export async function addGroupMember(
  groupId: string,
  userId: string
): Promise<void> {
  const { error } = await getSupabase()
    .from('group_members')
    .insert({ group_id: groupId, user_id: userId });
  if (error) {
    throw new Error(error.message);
  }
}

export async function removeGroupMember(
  groupId: string,
  userId: string
): Promise<void> {
  const { error } = await getSupabase()
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', userId);
  if (error) {
    throw new Error(error.message);
  }
}
