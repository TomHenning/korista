import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Profile, Role } from '../types/db';
import { effectiveRole, readViewAs, storeViewAs } from './viewAs';
import { getSupabase } from './supabase';
import { clearUserData } from './clearUserData';

export const LOGIN_PROVIDERS = [
  { id: 'google', label: 'Google' },
  { id: 'azure', label: 'Microsoft' },
] as const;

export type LoginProviderId = (typeof LOGIN_PROVIDERS)[number]['id'];

export type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isActive: boolean;
  /** Rights the interface acts on: lowered when the user chose "Vis som" a lower role. */
  isEditor: boolean;
  isAdmin: boolean;
  /** The user's own role from the profile (null until loaded). */
  realRole: Role | null;
  /** The role the interface acts on (equal to realRole unless lowered). */
  viewRole: Role | null;
  /** Look at the app as a lower role; null or the own role goes back. Never raises rights. */
  setViewRole: (role: Role | null) => void;
  signInWithProvider: (provider: LoginProviderId) => Promise<void>;
  signInWithEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchProfile(userId: string): Promise<Profile | null> {
  try {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return data as Profile;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const user = session?.user ?? null;
  const userId = user?.id ?? null;

  useEffect(() => {
    let cancelled = false;

    // Sets session and profile together, and clears loading only after the
    // profile has been loaded, so consumers never see a signed-in user with
    // a profile that is still on its way.
    async function applySession(nextSession: Session | null) {
      const nextProfile = nextSession?.user?.id
        ? await fetchProfile(nextSession.user.id)
        : null;
      if (cancelled) return;
      setSession(nextSession);
      setProfile(nextProfile);
      setLoading(false);
    }

    getSupabase()
      .auth.getSession()
      .then(({ data }) => applySession(data.session))
      .catch(() => applySession(null));

    const subscriptionResult = getSupabase().auth.onAuthStateChange((event, nextSession) => {
      // Also covers sign-out in another tab and an expired session.
      if (event === 'SIGNED_OUT') void clearUserData();
      void applySession(nextSession);
    });

    return () => {
      cancelled = true;
      subscriptionResult.data.subscription.unsubscribe();
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    const nextProfile = await fetchProfile(userId);
    setProfile(nextProfile);
  }, [userId]);

  const isActive = profile?.status === 'active';
  const [chosenView, setChosenView] = useState<Role | null>(readViewAs);
  const realRole: Role | null = profile?.role ?? null;
  const viewRole: Role | null = realRole ? effectiveRole(realRole, chosenView) : null;
  const isEditor = isActive && (viewRole === 'editor' || viewRole === 'admin');
  const isAdmin = isActive && viewRole === 'admin';

  const setViewRole = useCallback(
    (role: Role | null) => {
      const next = role && role !== realRole ? role : null;
      storeViewAs(next);
      setChosenView(next);
    },
    [realRole]
  );

  const signInWithProvider = useCallback(async (provider: LoginProviderId) => {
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
  }, []);

  const signInWithEmail = useCallback(async (email: string) => {
    const { error } = await getSupabase().auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const signOut = useCallback(async () => {
    const auth = getSupabase().auth;
    try {
      // The global sign-out fails on a bad network. The local one removes the session from this
      // device before it calls the server, so a shared device is always signed out.
      const { error } = await auth.signOut();
      if (error) {
        await auth.signOut({ scope: 'local' });
      }
    } finally {
      await clearUserData();
      storeViewAs(null);
      setChosenView(null);
      setSession(null);
      setProfile(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      loading,
      isActive,
      isEditor,
      isAdmin,
      realRole,
      viewRole,
      setViewRole,
      signInWithProvider,
      signInWithEmail,
      signOut,
      refreshProfile,
    }),
    [
      session,
      user,
      profile,
      loading,
      isActive,
      isEditor,
      isAdmin,
      realRole,
      viewRole,
      setViewRole,
      signInWithProvider,
      signInWithEmail,
      signOut,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
