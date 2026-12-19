import type { Env } from './env';
import { verifyUser } from './auth';
import { error, HttpError } from './http';
import { userRest } from './supabase';
import { avatarKey } from './avatars';

async function deleteAuthUser(env: Env, userId: string): Promise<Response> {
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`
    }
  });

  if (!res.ok) {
    console.error('Account delete failed', res.status, await res.text());
    return error(env, 500, 'Failed to delete account');
  }

  // The profile went with the account; its picture in R2 goes too
  await env.FILES.delete(avatarKey(userId));
  return new Response(null, { status: 204 });
}

export async function handleAccountDelete(request: Request, env: Env): Promise<Response> {
  try {
    const { userId } = await verifyUser(request, env);
    return await deleteAuthUser(env, userId);
  } catch (e) {
    if (e instanceof Error) {
      return error(env, 401, e.message);
    }
    return error(env, 401, 'Authentication failed');
  }
}

/**
 * An admin turns down someone who signed up but was never approved. Only pending members
 * can be deleted this way: they have written nothing that would be lost.
 */
export async function handlePendingMemberDelete(request: Request, env: Env, memberId: string): Promise<Response> {
  const { token } = await verifyUser(request, env);
  // Checked with the caller's own token, so the database decides (is_admin, RLS on profiles)
  const rest = userRest(env, token);
  if (!(await rest.rpc<boolean>('is_admin', {}))) {
    throw new HttpError(403, 'Only admins may delete members');
  }
  const pending = await rest.select<{ id: string }>(
    'profiles',
    `id=eq.${encodeURIComponent(memberId)}&status=eq.pending&select=id`,
  );
  if (pending.length === 0) {
    throw new HttpError(404, 'No pending member with that id');
  }
  return deleteAuthUser(env, memberId);
}
