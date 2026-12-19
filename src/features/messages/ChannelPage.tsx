import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button, Card, EmptyState, ErrorMessage, Field, Icon, Page, Spinner } from '../../components';
import { formatRelative } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import { CHOIR_NAME } from '../../config';
import type { Group, Message, VoicePart } from '../../types/db';
import { useUnread } from './UnreadProvider';
import {
  deleteMessage,
  editMessage,
  listComments,
  listMessages,
  listMyGroups,
  markRead,
  PAGE_SIZE,
  sendMessage,
  subscribeToGroup,
} from './api';
import type { MessageView } from './api';
import MessageItem from './MessageItem';
import ChannelTabs from './ChannelTabs';
import styles from './ChannelPage.module.css';

type Author = { name: string; voice: VoicePart | null; avatar: string | null };
type Row = Message & Partial<Pick<MessageView, 'author_name' | 'author_voice_part' | 'author_avatar' | 'comment_count'>>;
type PendingScroll = { mode: 'bottom' } | { mode: 'keep'; top: number; height: number };

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}

function asView(row: Row, author: Author | undefined): MessageView {
  return {
    ...row,
    author_name: row.author_name ?? author?.name ?? '',
    author_voice_part: row.author_voice_part ?? author?.voice ?? null,
    author_avatar: row.author_avatar ?? author?.avatar ?? null,
    comment_count: row.comment_count ?? 0,
  };
}

const GROUP_MS = 5 * 60 * 1000;

// A message continues the one before when the same person wrote it shortly after, on the same day
function continuesPrevious(msg: MessageView, prev: MessageView | undefined, prevOpen: boolean): boolean {
  return (
    !!prev &&
    !prevOpen &&
    !msg.as_choir &&
    !prev.as_choir &&
    prev.author_id === msg.author_id &&
    formatRelative(prev.created_at) === formatRelative(msg.created_at) &&
    Date.parse(msg.created_at) - Date.parse(prev.created_at) < GROUP_MS
  );
}

function submitOnShortcut(e: React.KeyboardEvent<HTMLTextAreaElement>, submit: () => void) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    submit();
  }
}

export default function ChannelPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const { t } = useTranslation('messages');
  const { refresh, counts } = useUnread();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const { user, isEditor } = useAuth();
  const [asChoir, setAsChoir] = useState(false);
  const userId = user?.id;

  const [messages, setMessages] = useState<MessageView[]>([]);
  const [commentsByParent, setCommentsByParent] = useState<Record<string, MessageView[]>>({});
  const [openCommentId, setOpenCommentId] = useState<string | null>(null);
  const [replyBodies, setReplyBodies] = useState<Record<string, string>>({});
  const [newBody, setNewBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<PendingScroll | null>(null);
  const loadingOlderRef = useRef(false);
  const seenCommentsRef = useRef(new Map<string, string>());
  const authorsRef = useRef(new Map<string, Author>());

  const remember = useCallback((list: MessageView[]) => {
    for (const m of list) {
      if (m.author_name) {
        authorsRef.current.set(m.author_id, { name: m.author_name, voice: m.author_voice_part, avatar: m.author_avatar });
      }
    }
  }, []);

  const addComment = useCallback(
    (c: MessageView) => {
      const parentId = c.parent_id;
      if (!parentId) return;
      remember([c]);
      if (!seenCommentsRef.current.has(c.id)) {
        seenCommentsRef.current.set(c.id, parentId);
        setMessages((prev) =>
          prev.map((m) => (m.id === parentId ? { ...m, comment_count: m.comment_count + 1 } : m))
        );
      }
      setCommentsByParent((prev) => {
        const list = prev[parentId];
        if (!list || list.some((x) => x.id === c.id)) return prev;
        return { ...prev, [parentId]: [...list, c] };
      });
    },
    [remember]
  );

  const updateLocal = useCallback((id: string, patch: Partial<MessageView>) => {
    const apply = (m: MessageView): MessageView => (m.id === id ? { ...m, ...patch } : m);
    setMessages((prev) => prev.map(apply));
    setCommentsByParent((prev) =>
      Object.fromEntries(Object.entries(prev).map(([k, list]) => [k, list.map(apply)]))
    );
  }, []);

  const forgetMessage = useCallback((id: string) => {
    const parentId = seenCommentsRef.current.get(id);
    if (parentId) {
      seenCommentsRef.current.delete(id);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === parentId ? { ...m, comment_count: Math.max(0, m.comment_count - 1) } : m
        )
      );
    }
    setMessages((prev) => prev.filter((m) => m.id !== id));
    setCommentsByParent((prev) =>
      Object.fromEntries(Object.entries(prev).map(([k, list]) => [k, list.filter((m) => m.id !== id)]))
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    listMyGroups()
      .then((list) => {
        if (!cancelled) setGroups(list);
      })
      .catch((e) => {
        if (!cancelled) setGroupsError(errorText(e, t('loadError')));
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  // /messages opens «Alle» (the first channel); the URL then names it, so links and Back work.
  useEffect(() => {
    if (!groupId && groups && groups.length > 0) {
      navigate(`/messages/${groups[0].id}`, { replace: true });
    }
  }, [groupId, groups, navigate]);

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    seenCommentsRef.current = new Map();
    setLoading(true);
    setError(null);
    setHasMore(true);
    setMessages([]);
    setCommentsByParent({});
    setOpenCommentId(null);

    listMessages(groupId)
      .then((data) => {
        if (cancelled) return;
        remember(data);
        pendingScrollRef.current = { mode: 'bottom' };
        setMessages(data);
        // A short first page means there is nothing older to fetch.
        setHasMore(data.length >= PAGE_SIZE);
        setLoading(false);
        markRead(groupId)
          .then(() => refresh())
          .catch(() => {});
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(errorText(e, t('loadError')));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [groupId, refresh, remember, t]);

  useLayoutEffect(() => {
    const el = listRef.current;
    const pending = pendingScrollRef.current;
    if (!el || !pending) return;
    pendingScrollRef.current = null;
    el.scrollTop =
      pending.mode === 'bottom' ? el.scrollHeight : pending.top + (el.scrollHeight - pending.height);
  }, [messages]);

  useEffect(() => {
    if (!groupId) return;
    return subscribeToGroup(groupId, (type, row) => {
      if (type === 'DELETE') {
        forgetMessage(row.id);
        return;
      }
      if (type === 'UPDATE') {
        updateLocal(row.id, { body: row.body, edited_at: row.edited_at });
        return;
      }
      const view = asView(row, authorsRef.current.get(row.author_id));
      if (view.parent_id) {
        addComment(view);
        return;
      }
      remember([view]);
      setMessages((prev) => (prev.some((m) => m.id === view.id) ? prev : [...prev, view]));
      if (document.visibilityState === 'visible') {
        markRead(groupId)
          .then(() => refresh())
          .catch(() => {});
      }
    });
  }, [groupId, refresh, remember, addComment, updateLocal, forgetMessage]);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!groupId || !oldest || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const older = await listMessages(groupId, oldest.created_at);
      if (older.length < PAGE_SIZE) setHasMore(false);
      if (older.length === 0) return;
      remember(older);
      const el = listRef.current;
      if (el) {
        pendingScrollRef.current = { mode: 'keep', top: el.scrollTop, height: el.scrollHeight };
      }
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !known.has(m.id)), ...prev];
      });
    } catch (e) {
      setActionError(errorText(e, t('loadError')));
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  };

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (e.currentTarget.scrollTop === 0 && hasMore && messages.length > 0) {
      void loadOlder();
    }
  };

  const toggleComments = async (id: string) => {
    if (openCommentId === id) {
      setOpenCommentId(null);
      return;
    }
    setOpenCommentId(id);
    if (commentsByParent[id]) return;
    try {
      const list = await listComments(id);
      for (const c of list) {
        if (c.parent_id) seenCommentsRef.current.set(c.id, c.parent_id);
      }
      remember(list);
      setCommentsByParent((prev) => (prev[id] ? prev : { ...prev, [id]: list }));
    } catch (e) {
      setActionError(errorText(e, t('loadError')));
    }
  };

  const sendNew = async () => {
    const body = newBody.trim();
    if (!groupId || sending || !body) return;
    setSending(true);
    setActionError(null);
    try {
      const sent = await sendMessage(groupId, body, undefined, asChoir);
      remember([sent]);
      setNewBody('');
      setAsChoir(false);
      pendingScrollRef.current = { mode: 'bottom' };
      setMessages((prev) => [...prev.filter((m) => m.id !== sent.id), sent]);
      refresh();
    } catch (e) {
      setActionError(errorText(e, t('sendError')));
    } finally {
      setSending(false);
    }
  };

  const sendReply = async (parentId: string) => {
    const body = (replyBodies[parentId] ?? '').trim();
    if (!groupId || sending || !body) return;
    setSending(true);
    setActionError(null);
    try {
      const sent = await sendMessage(groupId, body, parentId);
      setReplyBodies((prev) => ({ ...prev, [parentId]: '' }));
      addComment(sent);
    } catch (e) {
      setActionError(errorText(e, t('sendError')));
    } finally {
      setSending(false);
    }
  };

  const handleEdit = async (id: string, body: string) => {
    setActionError(null);
    try {
      await editMessage(id, body);
      updateLocal(id, { body, edited_at: new Date().toISOString() });
    } catch (e) {
      setActionError(errorText(e, t('saveError')));
    }
  };

  const handleDelete = async (id: string) => {
    setActionError(null);
    try {
      await deleteMessage(id);
      forgetMessage(id);
    } catch (e) {
      setActionError(errorText(e, t('deleteError')));
    }
  };

  const itemActions = {
    onEdit: (id: string, body: string) => void handleEdit(id, body),
    onDelete: (id: string) => void handleDelete(id),
  };

  const tabs = groups ? <ChannelTabs groups={groups} activeId={groupId} unread={counts} /> : null;

  if (groupsError) {
    return (
      <Page title={t('title')} fill>
        <ErrorMessage message={groupsError} />
      </Page>
    );
  }

  if (!groupId) {
    return (
      <Page title={t('title')} fill>
        {groups && groups.length === 0 ? (
          <Card>
            <EmptyState text={t('noMessages')} />
          </Card>
        ) : (
          <Spinner />
        )}
      </Page>
    );
  }

  if (loading) {
    return (
      <Page title={t('title')} fill>
        {tabs}
        <Spinner />
      </Page>
    );
  }

  if (error) {
    return (
      <Page title={t('title')} fill>
        {tabs}
        <ErrorMessage message={error} />
      </Page>
    );
  }

  const renderThread = (msg: MessageView, index: number) => {
    const isOpen = openCommentId === msg.id;
    const comments = commentsByParent[msg.id] ?? [];
    const replyText = replyBodies[msg.id] ?? '';
    const prev = messages[index - 1];
    const day = formatRelative(msg.created_at);
    const newDay = !prev || formatRelative(prev.created_at) !== day;
    return (
      <div key={msg.id}>
        {newDay && <p className={styles.day}>{day}</p>}
        <MessageItem
          message={msg}
          own={msg.author_id === userId}
          grouped={continuesPrevious(msg, prev, openCommentId === prev?.id)}
          {...itemActions}
          onOpenComments={(id) => void toggleComments(id)}
        />
        {isOpen && (
          <div className={styles.replies}>
            {comments.map((c) => (
              <MessageItem
                key={c.id}
                message={c}
                own={c.author_id === userId}
                {...itemActions}
              />
            ))}
            <form
              className={styles.composer}
              onSubmit={(e) => {
                e.preventDefault();
                void sendReply(msg.id);
              }}
            >
              <Field
                as="textarea"
                label={t('reply')}
                value={replyText}
                onChange={(e) =>
                  setReplyBodies((prev) => ({ ...prev, [msg.id]: e.target.value }))
                }
                onKeyDown={(e) => submitOnShortcut(e, () => void sendReply(msg.id))}
              />
              <Button
                type="submit"
                variant="primary"
                busy={sending}
                disabled={sending || !replyText.trim()}
              >
                {t('send')}
              </Button>
            </form>
          </div>
        )}
      </div>
    );
  };

  return (
    <Page title={t('title')} fill>
      {tabs}
      <div ref={listRef} role="log" aria-label={t('title')} onScroll={onScroll} className={styles.log}>
        {messages.length > 0 && hasMore && (
          <div className={styles.older}>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              busy={loadingOlder}
              onClick={() => void loadOlder()}
            >
              {t('loadOlder')}
            </Button>
          </div>
        )}
        {messages.length === 0 ? (
          <Card>
            <EmptyState text={t('noMessagesInChannel')} />
          </Card>
        ) : (
          messages.map(renderThread)
        )}
      </div>
      {actionError && <ErrorMessage message={actionError} />}
      <form className={styles.chatComposer} onSubmit={(e) => { e.preventDefault(); void sendNew(); }}>
        {isEditor && (
          <div className={styles.composerTools}>
            <label className={styles.asChoir}>
              <input type="checkbox" checked={asChoir} onChange={(e) => setAsChoir(e.target.checked)} />
              {t('sendAsChoir', { name: CHOIR_NAME })}
            </label>
            <Link className={styles.pollLink} to={`/polls/new?group=${groupId}`}>
              <Icon>
                <path d="M5 20V10" />
                <path d="M12 20V4" />
                <path d="M19 20v-7" />
              </Icon>
              {t('newPoll')}
            </Link>
          </div>
        )}
        <div className={styles.inputRow}>
          <textarea
            className={styles.input}
            rows={1}
            aria-label={t('composerPlaceholder')}
            placeholder={t('composerPlaceholder')}
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            onKeyDown={(e) => submitOnShortcut(e, () => void sendNew())}
          />
          <Button
            type="submit"
            variant="primary"
            className={styles.sendButton}
            aria-label={t('send')}
            busy={sending}
            disabled={sending || !newBody.trim()}
          >
            <Icon>
              <path d="M5 12h14" />
              <path d="m13 6 6 6-6 6" />
            </Icon>
          </Button>
        </div>
      </form>
    </Page>
  );
}
