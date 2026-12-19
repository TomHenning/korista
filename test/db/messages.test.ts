// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addUser, asService, asUser, createDb, expectDenied } from './harness';

let db: PGlite;
let seq = 0;

beforeAll(async () => {
  db = await createDb();
});

afterAll(async () => {
  await db.close();
});

type Status = 'pending' | 'active' | 'inactive';
type Role = 'member' | 'editor' | 'admin';

interface UserOpts {
  status?: Status;
  role?: Role;
  voice?: string | null;
}

/** Creates an auth user (and its profile) and sets its state as the superuser. */
async function makeUser(name: string, opts: UserOpts = {}): Promise<string> {
  seq += 1;
  const id = await addUser(db, { email: `${name.toLowerCase()}-${seq}@test.no`, name });
  await db.query('UPDATE profiles SET status = $2, role = $3, voice_part = $4 WHERE id = $1', [
    id,
    opts.status ?? 'active',
    opts.role ?? 'member',
    opts.voice ?? null,
  ]);
  return id;
}

async function groupIdOf(slug: string): Promise<string> {
  const r = await db.query<{ id: string }>('SELECT id::text AS id FROM groups WHERE slug = $1', [slug]);
  const row = r.rows[0];
  if (!row) {
    throw new Error(`no group with slug ${slug}`);
  }
  return row.id;
}

/** Creates a fresh custom group with the given members, so tests do not share message state. */
async function makeCustomGroup(memberIds: string[]): Promise<string> {
  seq += 1;
  const r = await db.query<{ id: string }>(
    "INSERT INTO groups (slug, name_nb, name_en, kind) VALUES ($1, $1, $1, 'custom') RETURNING id::text AS id",
    [`custom-${seq}`]
  );
  const gid = r.rows[0]?.id;
  if (!gid) {
    throw new Error('custom group insert failed');
  }
  for (const m of memberIds) {
    await db.query('INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)', [gid, m]);
  }
  return gid;
}

async function postMessage(
  userId: string,
  groupId: string,
  body: string,
  parentId: string | null = null
): Promise<string> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      'INSERT INTO messages (group_id, author_id, body, parent_id) VALUES ($1, $2, $3, $4) RETURNING id::text AS id',
      [groupId, userId, body, parentId]
    )
  );
  const id = r.rows[0]?.id;
  if (!id) {
    throw new Error('message insert failed');
  }
  return id;
}

async function visibleMessages(userId: string, groupId: string): Promise<{ id: string; body: string }[]> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string; body: string }>('SELECT id::text AS id, body FROM messages WHERE group_id = $1', [
      groupId,
    ])
  );
  return r.rows;
}

/** Returns the number of rows changed by the update (0 when RLS hides the row). */
async function updateBody(userId: string, msgId: string, body: string): Promise<number> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      'UPDATE messages SET body = $2, edited_at = now() WHERE id = $1 RETURNING id::text AS id',
      [msgId, body]
    )
  );
  return r.rows.length;
}

/** Returns the number of rows deleted (0 when RLS hides the row). */
async function deleteMessage(userId: string, msgId: string): Promise<number> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>('DELETE FROM messages WHERE id = $1 RETURNING id::text AS id', [msgId])
  );
  return r.rows.length;
}

async function storedBody(msgId: string): Promise<string | undefined> {
  const r = await db.query<{ body: string }>('SELECT body FROM messages WHERE id = $1', [msgId]);
  return r.rows[0]?.body;
}

async function markRead(userId: string, groupId: string): Promise<void> {
  await asUser(db, userId, (tx) =>
    tx.query(
      'INSERT INTO message_reads (user_id, group_id, last_read_at) VALUES ($1, $2, now()) ' +
        'ON CONFLICT (user_id, group_id) DO UPDATE SET last_read_at = excluded.last_read_at',
      [userId, groupId]
    )
  );
}

async function unreadFor(userId: string, groupId: string): Promise<number> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ group_id: string; unread: number }>('SELECT group_id::text AS group_id, unread FROM unread_counts()')
  );
  return r.rows.find((row) => row.group_id === groupId)?.unread ?? 0;
}

async function addSubscription(userId: string, endpoint: string): Promise<string> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ id: string }>(
      'INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4) RETURNING id::text AS id',
      [userId, endpoint, 'p256dh-key', 'auth-key']
    )
  );
  const id = r.rows[0]?.id;
  if (!id) {
    throw new Error('subscription insert failed');
  }
  return id;
}

interface PollSetup {
  pollId: string;
  optionIds: string[];
}

async function makePoll(
  editorId: string,
  groupId: string,
  opts: { multiple?: boolean; closesAt?: string | null; options?: string[] } = {}
): Promise<PollSetup> {
  const pollR = await asUser(db, editorId, (tx) =>
    tx.query<{ id: string }>(
      'INSERT INTO polls (group_id, question, multiple, closes_at, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id',
      [groupId, 'Hva passer?', opts.multiple ?? false, opts.closesAt ?? null, editorId]
    )
  );
  const pollId = pollR.rows[0]?.id;
  if (!pollId) {
    throw new Error('poll insert failed');
  }
  const optionIds: string[] = [];
  let position = 1;
  for (const label of opts.options ?? ['Ja', 'Nei']) {
    const r = await asUser(db, editorId, (tx) =>
      tx.query<{ id: string }>(
        'INSERT INTO poll_options (poll_id, label, position) VALUES ($1, $2, $3) RETURNING id::text AS id',
        [pollId, label, position]
      )
    );
    const optId = r.rows[0]?.id;
    if (!optId) {
      throw new Error('option insert failed');
    }
    optionIds.push(optId);
    position += 1;
  }
  return { pollId, optionIds };
}

async function vote(userId: string, pollId: string, optionId: string): Promise<void> {
  await asUser(db, userId, (tx) =>
    tx.query('INSERT INTO poll_votes (poll_id, option_id, user_id) VALUES ($1, $2, $3)', [
      pollId,
      optionId,
      userId,
    ])
  );
}

async function countVotes(userId: string, pollId: string): Promise<number> {
  const r = await asUser(db, userId, (tx) =>
    tx.query<{ n: number }>('SELECT count(*)::int AS n FROM poll_votes WHERE poll_id = $1', [pollId])
  );
  return r.rows[0]?.n ?? 0;
}

const PAST = (): string => new Date(Date.now() - 86_400_000).toISOString();

describe('messages schema', () => {
  describe('voice group privacy', () => {
    it('an active 1. tenor member can read and post in the 1. tenor group', async () => {
      const t1 = await makeUser('T1Privacy', { voice: 'T1' });
      const t1Gid = await groupIdOf('t1');
      const msgId = await postMessage(t1, t1Gid, 'Hei T1');
      const rows = await visibleMessages(t1, t1Gid);
      expect(rows.map((r) => r.id)).toContain(msgId);
    });

    it('a 1. bass member cannot read or post in the 1. tenor group', async () => {
      const t1 = await makeUser('T1Hidden', { voice: 'T1' });
      const b1 = await makeUser('B1Hidden', { voice: 'B1' });
      const t1Gid = await groupIdOf('t1');
      const msgId = await postMessage(t1, t1Gid, 'Kun for T1');

      const seen = await visibleMessages(b1, t1Gid);
      expect(seen.map((r) => r.id)).not.toContain(msgId);

      await expectDenied(
        asUser(db, b1, (tx) =>
          tx.query('INSERT INTO messages (group_id, author_id, body) VALUES ($1, $2, $3)', [
            t1Gid,
            b1,
            'Skal feile',
          ])
        )
      );
      const stored = await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM messages WHERE group_id = $1 AND author_id = $2',
        [t1Gid, b1]
      );
      expect(stored.rows[0]?.n).toBe(0);
    });
  });

  describe('author_id requirement', () => {
    it('a member can post with their own author_id', async () => {
      const m = await makeUser('AuthorOk');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(m, alle, 'Min melding');
      const stored = await db.query<{ author_id: string }>('SELECT author_id::text AS author_id FROM messages WHERE id = $1', [
        msgId,
      ]);
      expect(stored.rows[0]?.author_id).toBe(m);
    });

    it('a member cannot post with another user as author_id', async () => {
      const m1 = await makeUser('AuthorDeny1');
      const m2 = await makeUser('AuthorDeny2');
      const alle = await groupIdOf('alle');
      await expectDenied(
        asUser(db, m1, (tx) =>
          tx.query('INSERT INTO messages (group_id, author_id, body) VALUES ($1, $2, $3)', [alle, m2, 'Forfalsket'])
        )
      );
    });
  });

  describe('update and delete ownership', () => {
    it('the author can update their message', async () => {
      const m = await makeUser('Updater');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(m, alle, 'Original');
      expect(await updateBody(m, msgId, 'Oppdatert')).toBe(1);
      expect(await storedBody(msgId)).toBe('Oppdatert');
    });

    it('another member cannot update the message', async () => {
      const author = await makeUser('UpdAuthor');
      const other = await makeUser('UpdOther');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(author, alle, 'Originalt innhold');
      expect(await updateBody(other, msgId, 'Hacket')).toBe(0);
      expect(await storedBody(msgId)).toBe('Originalt innhold');
    });

    it('the author can delete their message', async () => {
      const m = await makeUser('Deleter');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(m, alle, 'Slettes');
      expect(await deleteMessage(m, msgId)).toBe(1);
      expect(await storedBody(msgId)).toBeUndefined();
    });

    it('another member cannot delete the message', async () => {
      const author = await makeUser('DelAuthor');
      const other = await makeUser('DelOther');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(author, alle, 'Beskyttet');
      expect(await deleteMessage(other, msgId)).toBe(0);
      expect(await storedBody(msgId)).toBe('Beskyttet');
    });

    it('an admin can delete any message', async () => {
      const admin = await makeUser('AdminDel', { role: 'admin' });
      const m = await makeUser('DelTarget');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(m, alle, 'Admin sletter');
      expect(await deleteMessage(admin, msgId)).toBe(1);
      expect(await storedBody(msgId)).toBeUndefined();
    });
  });

  describe('parent_id constraint', () => {
    it('a reply to a message in the same group is accepted', async () => {
      const m = await makeUser('ReplyAuthor');
      const alle = await groupIdOf('alle');
      const parentId = await postMessage(m, alle, 'Forelder');
      const replyId = await postMessage(m, alle, 'Svar', parentId);
      const rows = await visibleMessages(m, alle);
      expect(rows.map((r) => r.id)).toContain(replyId);
    });

    it('a reply to a message in another group is rejected', async () => {
      // Member of both Alle and 1. tenor, so only the parent check can reject the reply.
      const m = await makeUser('CrossReply', { voice: 'T1' });
      const alle = await groupIdOf('alle');
      const t1 = await groupIdOf('t1');
      const parentId = await postMessage(m, alle, 'Alle-forelder');
      await expectDenied(
        asUser(db, m, (tx) =>
          tx.query('INSERT INTO messages (group_id, author_id, body, parent_id) VALUES ($1, $2, $3, $4)', [
            t1,
            m,
            'Kryssvar',
            parentId,
          ])
        )
      );
    });
  });

  describe('unread_counts', () => {
    it('shows no unread messages before any message is posted', async () => {
      const m = await makeUser('UnreadZeroM');
      const o = await makeUser('UnreadZeroO');
      const gid = await makeCustomGroup([m, o]);
      expect(await unreadFor(m, gid)).toBe(0);
    });

    it('counts a message from another member as unread', async () => {
      const m = await makeUser('UnreadM');
      const o = await makeUser('UnreadO');
      const gid = await makeCustomGroup([m, o]);
      await postMessage(o, gid, 'Fra andre');
      expect(await unreadFor(m, gid)).toBe(1);
    });

    it('does not count the caller own messages', async () => {
      const m = await makeUser('UnreadSelfM');
      const o = await makeUser('UnreadSelfO');
      const gid = await makeCustomGroup([m, o]);
      await postMessage(m, gid, 'Min egen');
      expect(await unreadFor(m, gid)).toBe(0);
      expect(await unreadFor(o, gid)).toBe(1);
    });

    it('returns to 0 after marking read, and counts only messages after the read time', async () => {
      const m = await makeUser('UnreadMarkM');
      const o = await makeUser('UnreadMarkO');
      const gid = await makeCustomGroup([m, o]);
      await postMessage(o, gid, 'Før lesing');
      expect(await unreadFor(m, gid)).toBe(1);

      await markRead(m, gid);
      expect(await unreadFor(m, gid)).toBe(0);

      await postMessage(o, gid, 'Etter lesing');
      expect(await unreadFor(m, gid)).toBe(1);
    });
  });

  describe('message_reads', () => {
    it('a member upserts their own read marker', async () => {
      const m = await makeUser('ReadMarker');
      const alle = await groupIdOf('alle');
      await markRead(m, alle);
      await markRead(m, alle);
      const r = await asUser(db, m, (tx) =>
        tx.query<{ user_id: string }>('SELECT user_id::text AS user_id FROM message_reads WHERE group_id = $1', [alle])
      );
      expect(r.rows).toEqual([{ user_id: m }]);
    });

    it('a member cannot write a read marker for another user', async () => {
      const m = await makeUser('ReadDeny');
      const other = await makeUser('ReadVictim');
      const gid = await makeCustomGroup([m, other]);
      await expectDenied(
        asUser(db, m, (tx) =>
          tx.query('INSERT INTO message_reads (user_id, group_id, last_read_at) VALUES ($1, $2, now())', [other, gid])
        )
      );
      const stored = await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM message_reads WHERE user_id = $1 AND group_id = $2',
        [other, gid]
      );
      expect(stored.rows[0]?.n).toBe(0);
    });
  });

  describe('push_subscriptions are private', () => {
    it('a member can see and delete their own subscription', async () => {
      const m = await makeUser('PushOwn');
      const subId = await addSubscription(m, 'https://fcm.googleapis.com/fcm/send/own');
      const seen = await asUser(db, m, (tx) =>
        tx.query<{ id: string }>('SELECT id::text AS id FROM push_subscriptions WHERE user_id = $1', [m])
      );
      expect(seen.rows.map((r) => r.id)).toEqual([subId]);
      const deleted = await asUser(db, m, (tx) =>
        tx.query<{ id: string }>('DELETE FROM push_subscriptions WHERE id = $1 RETURNING id::text AS id', [subId])
      );
      expect(deleted.rows.length).toBe(1);
    });

    it('a member cannot update a subscription, so an upsert is refused', async () => {
      const m = await makeUser('PushUpsert');
      await expectDenied(
        asUser(db, m, (tx) =>
          tx.query(
            `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, 'p', 'a')
             ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh`,
            [m, 'https://wns2-ln2p.notify.windows.com/w/?token=upsert']
          )
        )
      );
    });

    it('a member saves a subscription again the way the app does: delete by endpoint, then insert', async () => {
      const m = await makeUser('PushResave');
      const endpoint = 'https://wns2-ln2p.notify.windows.com/w/?token=resave';
      const save = () =>
        asUser(db, m, async (tx) => {
          await tx.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
          await tx.query(
            `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES ($1, $2, 'p', 'a', 'Edge')`,
            [m, endpoint]
          );
        });
      await save();
      await save();
      const stored = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM push_subscriptions WHERE endpoint = $1', [
        endpoint,
      ]);
      expect(stored.rows[0]?.n).toBe(1);
    });

    it("a member cannot take over another member's subscription by saving the same endpoint", async () => {
      const a = await makeUser('PushTakeA');
      const b = await makeUser('PushTakeB');
      const endpoint = 'https://fcm.googleapis.com/fcm/send/shared-browser';
      const subId = await addSubscription(a, endpoint);
      await expect(
        asUser(db, b, async (tx) => {
          await tx.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
          await tx.query(`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, 'p', 'a')`, [
            b,
            endpoint,
          ]);
        })
      ).rejects.toThrow(/duplicate key/);
      const owner = await db.query<{ user_id: string }>('SELECT user_id::text AS user_id FROM push_subscriptions WHERE id = $1', [
        subId,
      ]);
      expect(owner.rows[0]?.user_id).toBe(a);
    });

    it('another member cannot see a subscription', async () => {
      const a = await makeUser('PushA');
      const b = await makeUser('PushB');
      const subId = await addSubscription(a, 'https://fcm.googleapis.com/fcm/send/a-private');
      const seen = await asUser(db, b, (tx) => tx.query<{ id: string }>('SELECT id::text AS id FROM push_subscriptions'));
      expect(seen.rows.map((r) => r.id)).not.toContain(subId);
    });

    it('another member cannot delete a subscription', async () => {
      const a = await makeUser('PushDelA');
      const b = await makeUser('PushDelB');
      const subId = await addSubscription(a, 'https://fcm.googleapis.com/fcm/send/a-keep');
      const deleted = await asUser(db, b, (tx) =>
        tx.query<{ id: string }>('DELETE FROM push_subscriptions WHERE id = $1 RETURNING id::text AS id', [subId])
      );
      expect(deleted.rows.length).toBe(0);
      const stored = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM push_subscriptions WHERE id = $1', [
        subId,
      ]);
      expect(stored.rows[0]?.n).toBe(1);
    });

    it('service access can read all subscriptions', async () => {
      const a = await makeUser('PushSvc');
      const subId = await addSubscription(a, 'https://fcm.googleapis.com/fcm/send/svc');
      const r = await asService(db, (d) =>
        d.query<{ id: string }>('SELECT id::text AS id FROM push_subscriptions WHERE id = $1', [subId])
      );
      expect(r.rows.length).toBe(1);
    });
  });

  describe('polls', () => {
    it('an editor creates a poll with two options in Alle', async () => {
      const editor = await makeUser('PollEditor', { role: 'editor' });
      const alle = await groupIdOf('alle');
      const { pollId } = await makePoll(editor, alle);
      const opts = await asUser(db, editor, (tx) =>
        tx.query<{ n: number }>('SELECT count(*)::int AS n FROM poll_options WHERE poll_id = $1', [pollId])
      );
      expect(opts.rows[0]?.n).toBe(2);
    });

    it('an ordinary member cannot create a poll', async () => {
      const m = await makeUser('PollMember');
      const alle = await groupIdOf('alle');
      await expectDenied(
        asUser(db, m, (tx) =>
          tx.query('INSERT INTO polls (group_id, question, created_by) VALUES ($1, $2, $3)', [alle, 'Nei', m])
        )
      );
    });

    it('a member can vote once on a single-choice poll', async () => {
      const editor = await makeUser('VoteEditor', { role: 'editor' });
      const m = await makeUser('VoteMember');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle);
      const first = optionIds[0];
      if (!first) throw new Error('no option');
      await vote(m, pollId, first);
      expect(await countVotes(m, pollId)).toBe(1);
    });

    it('a second vote on a single-choice poll is rejected', async () => {
      const editor = await makeUser('Vote2Editor', { role: 'editor' });
      const m = await makeUser('Vote2Member');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle);
      const first = optionIds[0];
      const second = optionIds[1];
      if (!first || !second) throw new Error('missing options');
      await vote(m, pollId, first);
      await expectDenied(vote(m, pollId, second));
      expect(await countVotes(m, pollId)).toBe(1);
    });

    it('a multiple-choice poll accepts two votes from one member', async () => {
      const editor = await makeUser('VoteMultiEditor', { role: 'editor' });
      const m = await makeUser('VoteMultiMember');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle, { multiple: true, options: ['A', 'B'] });
      const first = optionIds[0];
      const second = optionIds[1];
      if (!first || !second) throw new Error('missing options');
      await vote(m, pollId, first);
      await vote(m, pollId, second);
      expect(await countVotes(m, pollId)).toBe(2);
    });
  });

  describe('votes on closed polls', () => {
    it('a vote on a closed poll is rejected', async () => {
      const editor = await makeUser('CloseEditor', { role: 'editor' });
      const m = await makeUser('CloseMember');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle, { closesAt: PAST() });
      const first = optionIds[0];
      if (!first) throw new Error('no option');
      await expectDenied(vote(m, pollId, first));
      expect(await countVotes(editor, pollId)).toBe(0);
    });

    it('a member cannot delete their vote from a closed poll', async () => {
      const editor = await makeUser('DelCloseEditor', { role: 'editor' });
      const m = await makeUser('DelCloseMember');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle);
      const first = optionIds[0];
      if (!first) throw new Error('no option');
      await vote(m, pollId, first);
      await db.query('UPDATE polls SET closes_at = $2 WHERE id = $1', [pollId, PAST()]);
      const deleted = await asUser(db, m, (tx) =>
        tx.query<{ option_id: string }>(
          'DELETE FROM poll_votes WHERE poll_id = $1 AND user_id = $2 RETURNING option_id::text AS option_id',
          [pollId, m]
        )
      );
      expect(deleted.rows.length).toBe(0);
      expect(await countVotes(editor, pollId)).toBe(1);
    });
  });

  describe('poll_results', () => {
    it('a group member gets vote counts per option', async () => {
      const editor = await makeUser('ResultEditor', { role: 'editor' });
      const m = await makeUser('ResultMember');
      const alle = await groupIdOf('alle');
      const { pollId, optionIds } = await makePoll(editor, alle, { options: ['A', 'B'] });
      const first = optionIds[0];
      const second = optionIds[1];
      if (!first || !second) throw new Error('missing options');
      await vote(m, pollId, first);
      const r = await asUser(db, m, (tx) =>
        tx.query<{ option_id: string; votes: number }>('SELECT option_id::text AS option_id, votes FROM poll_results($1)', [
          pollId,
        ])
      );
      expect(r.rows.find((row) => row.option_id === first)?.votes).toBe(1);
      expect(r.rows.find((row) => row.option_id === second)?.votes).toBe(0);
    });

    it('a non-member gets no results for the poll', async () => {
      const editor = await makeUser('ResultEditorT1', { role: 'editor', voice: 'T1' });
      const outsider = await makeUser('ResultOutsiderB1', { voice: 'B1' });
      const t1 = await groupIdOf('t1');
      const { pollId } = await makePoll(editor, t1);
      const r = await asUser(db, outsider, (tx) =>
        tx.query<{ option_id: string; votes: number }>('SELECT option_id::text AS option_id, votes FROM poll_results($1)', [
          pollId,
        ])
      );
      expect(r.rows).toEqual([]);
    });
  });

  describe('pending and inactive users', () => {
    it('a pending user cannot read messages of a group', async () => {
      const author = await makeUser('PendingAuthor');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(author, alle, 'Kun for medlemmer');
      const pending = await makeUser('PendingReader', { status: 'pending' });
      const seen = await visibleMessages(pending, alle);
      expect(seen.map((r) => r.id)).not.toContain(msgId);
      expect(seen).toEqual([]);
    });

    it('an inactive user cannot read messages of a group', async () => {
      const author = await makeUser('InactAuthor');
      const alle = await groupIdOf('alle');
      const msgId = await postMessage(author, alle, 'Kun aktive');
      const inactive = await makeUser('InactiveReader', { status: 'inactive', voice: 'T2' });
      const seen = await visibleMessages(inactive, alle);
      expect(seen.map((r) => r.id)).not.toContain(msgId);
      expect(seen).toEqual([]);
    });
  });
});

describe('message times and push endpoints', () => {
  it('sets a message time from the database, not from the member', async () => {
    const m = await makeUser('Future');
    const gid = await makeCustomGroup([m]);
    const r = await asUser(db, m, (tx) =>
      tx.query<{ minutes: number }>(
        "INSERT INTO messages (group_id, author_id, body, created_at) VALUES ($1, $2, 'Først for alltid', '2999-01-01') RETURNING abs(extract(epoch FROM created_at - now()) / 60)::float AS minutes",
        [gid, m]
      )
    );
    expect(r.rows[0]?.minutes).toBeLessThan(1);
  });

  it('accepts the browsers push services', async () => {
    const m = await makeUser('PushOk');
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-db5p.notify.windows.com/w/?token=abc',
    ]) {
      await expect(addSubscription(m, endpoint)).resolves.toBeTruthy();
    }
  });

  it('refuses any other push endpoint', async () => {
    const m = await makeUser('PushBad');
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil.example/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilpush.apple.com.example/x',
    ]) {
      await expect(addSubscription(m, endpoint), endpoint).rejects.toThrow(/push_subscriptions_endpoint_push_service/);
    }
  });
});
