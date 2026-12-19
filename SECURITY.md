# Security Policy

## Reporting vulnerabilities

If you discover a security vulnerability, please report it **privately** using GitHub’s “Report a vulnerability” feature on this repository. Do not open a public issue or pull request for security matters.

## Security model

Row Level Security (RLS) is enabled on every table with a default deny policy, and the Cloudflare Worker re‑checks every request for proper authentication and authorization. Secrets (Supabase service key, webhook secret, link signing secret, VAPID private key) exist only as Cloudflare Worker secrets and are never stored in the frontend or the repository.

The maintainer will acknowledge reports as soon as practical.
