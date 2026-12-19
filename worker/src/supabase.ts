import type { Env } from './env';
import { HttpError } from './http';

export interface RestClient {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
  select<T>(table: string, query: string): Promise<T[]>;
  insert<T>(table: string, row: Record<string, unknown>): Promise<T>;
  update<T>(table: string, query: string, patch: Record<string, unknown>): Promise<T>;
  remove(table: string, query: string): Promise<void>;
}

async function call<T>(
  env: Env,
  key: string,
  token: string,
  method: string,
  path: string,
  opts: { body?: unknown; prefer?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (opts.prefer) {
    headers.Prefer = opts.prefer;
  }

  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });

  if (!res.ok) {
    const text = await res.text();
    let message = text || res.statusText;
    try {
      const parsed = JSON.parse(text) as { message?: unknown };
      if (typeof parsed.message === 'string') {
        message = parsed.message;
      }
    } catch {
      message = text || res.statusText;
    }
    if (res.status >= 500) {
      // The details can name the schema; they belong in the Worker's log, not in the answer.
      console.error('Supabase request failed', res.status, message);
      throw new HttpError(res.status, 'Database error');
    }
    const status = res.status === 401 || res.status === 403 ? 403 : res.status;
    throw new HttpError(status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }

  return JSON.parse(text) as T;
}

function createRest(env: Env, key: string, token: string): RestClient {
  return {
    rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      return call<T>(env, key, token, 'POST', `rpc/${fn}`, { body: args });
    },
    select<T>(table: string, query: string): Promise<T[]> {
      return call<T[]>(env, key, token, 'GET', `${table}?${query}`);
    },
    async insert<T>(table: string, row: Record<string, unknown>): Promise<T> {
      const result = await call<unknown>(env, key, token, 'POST', table, {
        body: row,
        prefer: 'return=representation',
      });
      if (!Array.isArray(result) || result.length === 0) {
        throw new HttpError(500, 'Insert returned no row');
      }
      return result[0] as T;
    },
    async update<T>(table: string, query: string, patch: Record<string, unknown>): Promise<T> {
      const result = await call<unknown>(env, key, token, 'PATCH', `${table}?${query}`, {
        body: patch,
        prefer: 'return=representation',
      });
      if (!Array.isArray(result) || result.length === 0) {
        throw new HttpError(404, 'Update matched no row');
      }
      return result[0] as T;
    },
    async remove(table: string, query: string): Promise<void> {
      await call<void>(env, key, token, 'DELETE', `${table}?${query}`, {
        prefer: 'return=minimal',
      });
    },
  };
}

export function userRest(env: Env, token: string): RestClient {
  return createRest(env, env.SUPABASE_PUBLISHABLE_KEY, token);
}

export function serviceRest(env: Env): RestClient {
  return createRest(env, env.SUPABASE_SECRET_KEY, env.SUPABASE_SECRET_KEY);
}
