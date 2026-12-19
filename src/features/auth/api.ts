import { DEMO_PASSWORD } from '../../config';
import { getSupabase } from '../../lib/supabase';

export const LOGIN_PROVIDERS = [
  { id: 'google', labelKey: 'providers.google' },
  { id: 'azure', labelKey: 'providers.azure' },
] as const;

export type LoginProviderId = (typeof LOGIN_PROVIDERS)[number]['id'];

export async function signInWithProvider(provider: LoginProviderId): Promise<void> {
  const { error } = await getSupabase().auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: window.location.origin,
      scopes: provider === 'azure' ? 'email openid profile' : undefined,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signInWithMagicLink(email: string): Promise<void> {
  const { error } = await getSupabase().auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: window.location.origin,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signInToDemo(email: string, captchaToken: string | null): Promise<void> {
  const { error } = await getSupabase().auth.signInWithPassword({
    email,
    password: DEMO_PASSWORD ?? '',
    options: { captchaToken: captchaToken ?? undefined },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function joinWithCode(code: string): Promise<void> {
  const { error } = await getSupabase().rpc('join_with_code', { code });
  if (error) {
    if (error.message.includes('invalid_code')) {
      throw new Error('invalid_code');
    }
    throw new Error(error.message);
  }
}

export async function requestApproval(): Promise<void> {
  const { error } = await getSupabase().rpc('request_approval');
  if (error) {
    throw new Error(error.message);
  }
}
