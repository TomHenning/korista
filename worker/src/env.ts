export interface Env {
  FILES: R2Bucket;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  APP_ORIGIN: string;
  LINK_SECRET: string;
  HOOK_SECRET: string;
  VAPID_PUBLIC_KEY: string;
  /** Shared with the send-push Supabase Edge Function; sent in the x-push-secret header. */
  PUSH_SECRET: string;
  VAPID_SUBJECT: string;
  /** The calendar feed's name in members' calendar apps. */
  CHOIR_NAME?: string;
  /** 'true' in the public demo (docs/DEMO.md): files can be read but not added, changed or deleted, and accounts cannot be deleted. */
  DEMO?: string;
}
