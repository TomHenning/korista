import type { Env } from './env';
import { HttpError, preflight, error, corsHeaders } from './http';
import { handleUpload, handleLink, handleDownload, handleDelete, handleReplace } from './files';
import { handleMessageHook } from './push';
import { handleAccountDelete, handlePendingMemberDelete } from './account';
import { handleScheduled } from './cron';
import {
  handleCalendarFeed,
  handleCalendarRevoke,
  handleCalendarRotate,
  handleCalendarStatus,
} from './calendar';
import {
  handleAvatarUpload,
  handleAvatarDelete,
  handleGoogleAvatar,
  handleAvatarLinks,
  handleAvatarDownload,
} from './avatars';

const FILE_PATH = /^\/files\/([^/]+)$/;
const LINK_PATH = /^\/files\/([^/]+)\/link$/;
const REPLACE_PATH = /^\/files\/([^/]+)\/replace$/;
const MEMBER_DELETE_PATH = /^\/members\/([0-9a-f-]{36})\/delete$/i;
const AVATAR_PATH = /^\/avatars\/([0-9a-f-]{36})$/i;
const CALENDAR_FEED_PATH = /^\/calendar-feed\/([a-f0-9]{64})\.ics$/;

// In the demo anyone can sign in, so it must not store their files or let them delete the
// shared accounts. Signing a download link and the message hook only read.
function blockedInDemo(method: string, pathname: string): boolean {
  if (pathname === '/calendar-feed/status' || pathname === '/calendar-feed' || CALENDAR_FEED_PATH.test(pathname)) {
    return true;
  }
  if (method === 'DELETE') return true;
  return (
    method === 'POST' && !LINK_PATH.test(pathname) && pathname !== '/avatars/links' && pathname !== '/hooks/message'
  );
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return preflight(env);
  }

  if (env.DEMO === 'true' && blockedInDemo(request.method, pathname)) {
    return error(env, 403, 'Not available in the demo');
  }

  if (request.method === 'POST' && pathname === '/files') {
    return handleUpload(request, env);
  }

  const linkMatch = LINK_PATH.exec(pathname);
  if (request.method === 'POST' && linkMatch) {
    return handleLink(request, env, linkMatch[1]);
  }

  const replaceMatch = REPLACE_PATH.exec(pathname);
  if (request.method === 'POST' && replaceMatch) {
    return handleReplace(request, env, replaceMatch[1]);
  }

  const fileMatch = FILE_PATH.exec(pathname);
  if (request.method === 'GET' && fileMatch) {
    return handleDownload(request, env, fileMatch[1]);
  }
  if (request.method === 'DELETE' && fileMatch) {
    return handleDelete(request, env, fileMatch[1]);
  }

  if (request.method === 'POST' && pathname === '/avatar') {
    return handleAvatarUpload(request, env);
  }
  if (request.method === 'DELETE' && pathname === '/avatar') {
    return handleAvatarDelete(request, env);
  }
  if (request.method === 'POST' && pathname === '/avatar/google') {
    return handleGoogleAvatar(request, env);
  }
  if (request.method === 'POST' && pathname === '/avatars/links') {
    return handleAvatarLinks(request, env);
  }
  const avatarMatch = AVATAR_PATH.exec(pathname);
  if (request.method === 'GET' && avatarMatch) {
    return handleAvatarDownload(request, env, avatarMatch[1]);
  }

  if (request.method === 'POST' && pathname === '/hooks/message') {
    return handleMessageHook(request, env);
  }

  if (request.method === 'POST' && pathname === '/account/delete') {
    return handleAccountDelete(request, env);
  }

  if (pathname === '/calendar-feed/status' && request.method === 'GET') {
    return handleCalendarStatus(request, env);
  }
  if (pathname === '/calendar-feed' && request.method === 'POST') {
    return handleCalendarRotate(request, env);
  }
  if (pathname === '/calendar-feed' && request.method === 'DELETE') {
    return handleCalendarRevoke(request, env);
  }
  const calendarFeedMatch = CALENDAR_FEED_PATH.exec(pathname);
  if (calendarFeedMatch && request.method === 'GET') {
    return handleCalendarFeed(calendarFeedMatch[1], env);
  }

  const memberDeleteMatch = MEMBER_DELETE_PATH.exec(pathname);
  if (request.method === 'POST' && memberDeleteMatch) {
    return handlePendingMemberDelete(request, env, memberDeleteMatch[1]);
  }

  return error(env, 404, 'Not found');
}

function withCors(response: Response, env: Env, pathname: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(corsHeaders(env))) {
    headers.set(name, value);
  }
  headers.set('Access-Control-Max-Age', '86400');
  if (pathname.startsWith('/calendar-feed')) {
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (err) {
      if (err instanceof HttpError) {
        response = error(env, err.status, err.message);
      } else {
        console.error(err);
        response = error(env, 500, 'Internal error');
      }
    }
    return withCors(response, env, new URL(request.url).pathname);
  },
  scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): void {
    handleScheduled(event, env, ctx);
  },
} satisfies ExportedHandler<Env>;
