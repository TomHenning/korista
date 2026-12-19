import { supabase } from '../../lib/supabase';
import type { Group, Message, VoicePart } from '../../types/db';

export type MessageView = Message & {
  author_name: string;
  author_voice_part: VoicePart | null;
  /** The author's profiles.avatar_version: null without a picture. */
  author_avatar: string | null;
  comment_count: number;
};

export type Channel = {
  group: Group;
  last: MessageView | null;
};

export const PAGE_SIZE = 30;

type Author = { full_name: string; voice_part: VoicePart | null; avatar_version: string | null };

function authorOf(x: unknown): Author {
  const author = Array.isArray(x) ? x[0] : x;
  if (!author || typeof author !== 'object' || !('full_name' in author)) {
    return { full_name: '', voice_part: null, avatar_version: null };
  }
  const record = author as Record<string, unknown>;
  return {
    full_name: typeof record.full_name === 'string' ? record.full_name : '',
    voice_part: typeof record.voice_part === 'string' ? (record.voice_part as VoicePart) : null,
    avatar_version: typeof record.avatar_version === 'string' ? record.avatar_version : null,
  };
}

function mapMessageView(row: Record<string, unknown>): MessageView {
  const author = authorOf(row.author);
  return {
    id: typeof row.id === 'string' ? row.id : '',
    group_id: typeof row.group_id === 'string' ? row.group_id : '',
    author_id: typeof row.author_id === 'string' ? row.author_id : '',
    body: typeof row.body === 'string' ? row.body : '',
    parent_id: typeof row.parent_id === 'string' ? row.parent_id : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    edited_at: typeof row.edited_at === 'string' ? row.edited_at : null,
    as_choir: row.as_choir === true,
    author_name: author.full_name,
    author_voice_part: author.voice_part,
    author_avatar: author.avatar_version,
    comment_count: 0,
  };
}

/** The groups the user can read and post in, in channel order: Alle, voice parts, admins, the rest. */
export async function listMyGroups(): Promise<Group[]> {
  // voice_parts(sort) comes along through the foreign key, for the choir's voice order
  const { data: groups, error: groupsError } = await supabase.from('groups').select('*, voice_parts(sort)');
  if (groupsError) throw new Error(groupsError.message);

  const voiceSort = (g: Group): number =>
    (g as Group & { voice_parts?: { sort: number } | null }).voice_parts?.sort ?? 0;

  // One membership check per group, all at once rather than one after another.
  const checks = await Promise.all(
    (groups ?? []).map(async (group) => {
      const { data: inGroup, error: rpcError } = await supabase.rpc('in_group', { g: group.id });
      if (rpcError) throw new Error(rpcError.message);
      return inGroup === true;
    })
  );
  const groupsWithAccess: Group[] = (groups ?? []).filter((_, i) => checks[i]);

  groupsWithAccess.sort((a, b) => {
    if (a.kind === 'all' && b.kind !== 'all') return -1;
    if (a.kind !== 'all' && b.kind === 'all') return 1;
    if (a.kind === 'voice' && b.kind === 'voice') {
      return voiceSort(a) - voiceSort(b) || (a.voice_part ?? '').localeCompare(b.voice_part ?? '');
    }
    if (a.kind === 'voice' && b.kind !== 'voice') return -1;
    if (a.kind !== 'voice' && b.kind === 'voice') return 1;
    if (a.kind === 'admins' && b.kind !== 'admins') return -1;
    if (a.kind !== 'admins' && b.kind === 'admins') return 1;
    return (a.name_nb ?? '').localeCompare(b.name_nb ?? '');
  });
  return groupsWithAccess;
}

export async function listChannels(): Promise<Channel[]> {
  const groupsWithAccess = await listMyGroups();
  const channels: Channel[] = await Promise.all(
    groupsWithAccess.map(async (group) => {
      const messages = await listMessages(group.id, undefined, 1);
      return {
        group,
        last: messages.length > 0 ? messages[0] : null,
      };
    })
  );

  return channels;
}

export async function listMessages(
  groupId: string,
  before?: string,
  limitOverride?: number
): Promise<MessageView[]> {
  let query = supabase
    .from('messages')
    .select('*, author:profiles(full_name, voice_part, avatar_version)')
    .eq('group_id', groupId)
    .is('parent_id', null)
    .order('created_at', { ascending: false })
    .limit(limitOverride ?? PAGE_SIZE);

  if (before) {
    query = query.lt('created_at', before);
  }

  const { data: rows, error } = await query;
  if (error) throw new Error(error.message);

  const views: MessageView[] = (rows ?? []).map(mapMessageView);

  const ids = views.map((v) => v.id);
  if (ids.length > 0) {
    const { data: comments, error: commentsError } = await supabase
      .from('messages')
      .select('parent_id')
      .in('parent_id', ids);
    if (commentsError) throw new Error(commentsError.message);

    const counts: Record<string, number> = {};
    for (const comment of comments ?? []) {
      const parentId = comment.parent_id;
      if (parentId) {
        counts[parentId] = (counts[parentId] ?? 0) + 1;
      }
    }

    for (const view of views) {
      view.comment_count = counts[view.id] ?? 0;
    }
  }

  return views.reverse();
}

export async function listComments(parentId: string): Promise<MessageView[]> {
  const { data: rows, error } = await supabase
    .from('messages')
    .select('*, author:profiles(full_name, voice_part, avatar_version)')
    .eq('parent_id', parentId)
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);

  return (rows ?? []).map(mapMessageView);
}

export async function sendMessage(
  groupId: string,
  body: string,
  parentId?: string,
  asChoir = false
): Promise<MessageView> {
  const { data: authData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = authData.user;
  if (!user) throw new Error('No authenticated user');

  const { data: row, error } = await supabase
    .from('messages')
    .insert({
      group_id: groupId,
      body,
      parent_id: parentId ?? null,
      author_id: user.id,
      as_choir: asChoir,
    })
    .select('*, author:profiles(full_name, voice_part, avatar_version)')
    .single();

  if (error) throw new Error(error.message);

  return mapMessageView(row);
}

export async function editMessage(id: string, body: string): Promise<void> {
  const { error } = await supabase
    .from('messages')
    .update({ body, edited_at: new Date().toISOString() })
    .eq('id', id);

  if (error) throw new Error(error.message);
}

export async function deleteMessage(id: string): Promise<void> {
  const { error } = await supabase.from('messages').delete().eq('id', id);

  if (error) throw new Error(error.message);
}

export async function markRead(groupId: string): Promise<void> {
  const { data: authData, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(userError.message);
  const user = authData.user;
  if (!user) throw new Error('No authenticated user');

  const { error } = await supabase
    .from('message_reads')
    .upsert(
      {
        group_id: groupId,
        user_id: user.id,
        last_read_at: new Date().toISOString(),
      },
      { onConflict: 'group_id,user_id' }
    );

  if (error) throw new Error(error.message);
}

export function subscribeToGroup(
  groupId: string,
  onChange: (type: 'INSERT' | 'UPDATE' | 'DELETE', row: Message) => void
): () => void {
  const channel = supabase.channel('messages-' + groupId);

  channel.on(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table: 'messages',
      filter: 'group_id=eq.' + groupId,
    },
    (payload) => {
      let eventType: 'INSERT' | 'UPDATE' | 'DELETE';
      switch (payload.eventType) {
        case 'INSERT':
          eventType = 'INSERT';
          break;
        case 'UPDATE':
          eventType = 'UPDATE';
          break;
        case 'DELETE':
          eventType = 'DELETE';
          break;
        default:
          return;
      }

      const row = payload.new ?? payload.old;
      if (row) {
        onChange(eventType, row as Message);
      }
    }
  );

  channel.subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export function subscribeToAllMessages(onInsert: () => void): () => void {
  const channel = supabase.channel('messages-all');

  channel.on(
    'postgres_changes',
    {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
    },
    () => {
      onInsert();
    }
  );

  channel.subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

export async function unreadCounts(): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('unread_counts');
  if (error) throw new Error(error.message);

  const result: Record<string, number> = {};
  for (const row of data ?? []) {
    const record = row as { group_id: string; unread: number };
    result[record.group_id] = record.unread;
  }

  return result;
}
