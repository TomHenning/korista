import { supabase } from '../../lib/supabase'
import i18n from '../../i18n'
import type { Group, Poll, PollOption } from '../../types/db'

export interface PollWithDetails {
  id: string
  groupId: string
  question: string
  multiple: boolean
  closesAt: string | null
  isOpen: boolean
  options: { id: string; label: string; position: number }[]
  myOptionIds: string[]
  results: { optionId: string; votes: number; percent: number }[]
  totalVotes: number
  groupName: string
  hasVoted: boolean
}

export interface GroupOption {
  id: string
  nameNb: string
  nameEn: string
}

export interface NewPollInput {
  groupId: string
  question: string
  multiple: boolean
  closesAt: string | null
  options: string[]
}

type GroupNames = Pick<Group, 'id' | 'name_nb' | 'name_en'>
type PollRow = Poll & { poll_options: PollOption[] | null }

async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) {
    throw new Error('Not authenticated.')
  }
  return data.user.id
}

function groupLabel(group: GroupNames | undefined): string {
  if (!group) return ''
  return i18n.language?.startsWith('en') ? group.name_en : group.name_nb
}

function isOpen(closesAt: string | null, now = new Date()): boolean {
  return closesAt === null || new Date(closesAt) > now
}

function sortedOptions(options: PollOption[] | null): PollWithDetails['options'] {
  return [...(options ?? [])]
    .sort((a, b) => a.position - b.position)
    .map(({ id, label, position }) => ({ id, label, position }))
}

/** Percentages of all votes cast (for multiple choice, of all ticks), rounded. */
export function withPercent(
  counts: { optionId: string; votes: number }[],
): { results: PollWithDetails['results']; totalVotes: number } {
  const totalVotes = counts.reduce((sum, c) => sum + c.votes, 0)
  return {
    totalVotes,
    results: counts.map((c) => ({
      ...c,
      percent: totalVotes === 0 ? 0 : Math.round((100 * c.votes) / totalVotes),
    })),
  }
}

async function groupNames(): Promise<Map<string, GroupNames>> {
  const { data, error } = await supabase.from('groups').select('id, name_nb, name_en')
  if (error) {
    throw new Error('Could not load groups.')
  }
  return new Map((data ?? []).map((g: GroupNames) => [g.id, g]))
}

/** The option ids the current user voted for, per poll. */
async function myVotes(userId: string, pollIds: string[]): Promise<Map<string, string[]>> {
  const mine = new Map<string, string[]>()
  if (pollIds.length === 0) return mine
  const { data, error } = await supabase
    .from('poll_votes')
    .select('poll_id, option_id')
    .eq('user_id', userId)
    .in('poll_id', pollIds)
  if (error) {
    throw new Error('Could not load your votes.')
  }
  for (const v of (data ?? []) as { poll_id: string; option_id: string }[]) {
    mine.set(v.poll_id, [...(mine.get(v.poll_id) ?? []), v.option_id])
  }
  return mine
}

async function results(pollId: string): Promise<{ optionId: string; votes: number }[]> {
  const { data, error } = await supabase.rpc('poll_results', { p: pollId })
  if (error) {
    throw new Error('Could not load the results.')
  }
  return ((data ?? []) as { option_id: string; votes: number }[]).map((r) => ({
    optionId: r.option_id,
    votes: r.votes,
  }))
}

async function details(
  row: PollRow,
  groups: Map<string, GroupNames>,
  myOptionIds: string[],
): Promise<PollWithDetails> {
  const { results: counted, totalVotes } = withPercent(await results(row.id))
  return {
    id: row.id,
    groupId: row.group_id,
    question: row.question,
    multiple: row.multiple,
    closesAt: row.closes_at,
    isOpen: isOpen(row.closes_at),
    options: sortedOptions(row.poll_options),
    myOptionIds,
    results: counted,
    totalVotes,
    groupName: groupLabel(groups.get(row.group_id)),
    hasVoted: myOptionIds.length > 0,
  }
}

/** Polls in the user's groups (RLS limits the rows): open ones first, newest first. */
export async function listPolls(): Promise<PollWithDetails[]> {
  const userId = await currentUserId()
  const { data, error } = await supabase
    .from('polls')
    .select('*, poll_options (id, poll_id, label, position)')
    .order('created_at', { ascending: false })
  if (error) {
    throw new Error('Could not load polls.')
  }
  const rows = (data ?? []) as PollRow[]
  const [groups, mine] = await Promise.all([groupNames(), myVotes(userId, rows.map((r) => r.id))])
  const polls = await Promise.all(rows.map((r) => details(r, groups, mine.get(r.id) ?? [])))
  return polls.sort((a, b) => Number(b.isOpen) - Number(a.isOpen))
}

export async function getPoll(id: string): Promise<PollWithDetails> {
  const userId = await currentUserId()
  const { data, error } = await supabase
    .from('polls')
    .select('*, poll_options (id, poll_id, label, position)')
    .eq('id', id)
    .maybeSingle()
  if (error || !data) {
    throw new Error('Poll not found.')
  }
  const [groups, mine] = await Promise.all([groupNames(), myVotes(userId, [id])])
  return details(data as PollRow, groups, mine.get(id) ?? [])
}

/** Replaces the user's votes on a poll: delete the old ones, then insert the new. */
export async function vote(pollId: string, optionIds: string[]): Promise<void> {
  const userId = await currentUserId()
  const { error: deleteError } = await supabase
    .from('poll_votes')
    .delete()
    .eq('poll_id', pollId)
    .eq('user_id', userId)
  if (deleteError) {
    throw new Error('Could not save your vote.')
  }
  if (optionIds.length === 0) return
  const { error: insertError } = await supabase
    .from('poll_votes')
    .insert(optionIds.map((optionId) => ({ poll_id: pollId, option_id: optionId, user_id: userId })))
  if (insertError) {
    throw new Error('Could not save your vote.')
  }
}

/** Groups the user is in (in_group uses the same rules as the database policies). */
export async function listMyGroups(): Promise<GroupOption[]> {
  const { data, error } = await supabase.from('groups').select('id, name_nb, name_en').order('name_nb')
  if (error) {
    throw new Error('Could not load groups.')
  }
  const groups = (data ?? []) as GroupNames[]
  const member = await Promise.all(
    groups.map(async (g) => {
      const { data: inGroup, error: rpcError } = await supabase.rpc('in_group', { g: g.id })
      if (rpcError) {
        throw new Error('Could not load groups.')
      }
      return inGroup === true
    }),
  )
  return groups
    .filter((_, i) => member[i])
    .map((g) => ({ id: g.id, nameNb: g.name_nb, nameEn: g.name_en }))
}

export async function createPoll(input: NewPollInput): Promise<string> {
  const userId = await currentUserId()
  const { data: poll, error: pollError } = await supabase
    .from('polls')
    .insert({
      group_id: input.groupId,
      question: input.question.trim(),
      multiple: input.multiple,
      closes_at: input.closesAt,
      created_by: userId,
    })
    .select('id')
    .single()
  if (pollError || !poll) {
    throw new Error('Could not create the poll.')
  }
  const { error: optionsError } = await supabase.from('poll_options').insert(
    input.options.map((label, index) => ({ poll_id: poll.id, label: label.trim(), position: index })),
  )
  if (optionsError) {
    // Do not leave a poll without options behind.
    await supabase.from('polls').delete().eq('id', poll.id)
    throw new Error('Could not create the poll.')
  }
  return poll.id
}
