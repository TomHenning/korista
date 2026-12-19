/** The public demo's shared accounts (docs/DEMO.md); supabase/demo/seed.sql creates them. */
export const DEMO_ACCOUNTS = [
  { role: 'member', email: 'member@example.org' },
  { role: 'editor', email: 'editor@example.org' },
  { role: 'admin', email: 'admin@example.org' },
] as const;
